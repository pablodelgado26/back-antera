import prisma from "../lib/prisma.js";
import { notifyEveryone } from "./notificationController.js";
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";

const sellerSelect = {
  id: true,
  name: true,
  headline: true,
  avatar: true,
  vipUntil: true,
};

function isValidId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0;
}

function isVip(user) {
  return !!user?.vipUntil && new Date(user.vipUntil).getTime() > Date.now();
}

export async function getProducts(req, res) {
  try {
    const { search, city } = req.query;
    const where = {
      ...(city && { city: { contains: String(city) } }),
      ...(search && {
        OR: [
          { name: { contains: String(search) } },
          { description: { contains: String(search) } },
          { city: { contains: String(search) } },
        ],
      }),
    };
    const products = await prisma.product.findMany({
      where,
      take: 200,
      orderBy: [{ featuredUntil: "desc" }, { createdAt: "desc" }],
      include: { seller: { select: sellerSelect } },
    });
    products.sort((a, b) => Number(isVip(b.seller)) - Number(isVip(a.seller)) || b.createdAt - a.createdAt);
    res.json({
      success: true,
      data: products.map(product => ({
        ...product,
        reserved: product.reservedById !== null,
        isVip: isVip(product.seller),
      })),
    });
  } catch (error) {
    console.error("Erro ao listar produtos:", error);
    res.status(500).json({ success: false, error: "Não foi possível carregar os produtos." });
  }
}

export async function getProduct(req, res) {
  if (!isValidId(req.params.id)) return res.status(400).json({ success: false, error: "ID de produto inválido." });
  try {
    const product = await prisma.product.findUnique({
      where: { id: Number(req.params.id) },
      include: { seller: { select: sellerSelect } },
    });
    if (!product) return res.status(404).json({ success: false, error: "Produto não encontrado." });
    res.json({ success: true, data: { ...product, reserved: product.reservedById !== null, isVip: isVip(product.seller) } });
  } catch (error) {
    console.error("Erro ao carregar produto:", error);
    res.status(500).json({ success: false, error: "Não foi possível carregar o produto." });
  }
}

export async function createProduct(req, res) {
  const { name, description, city, emoji = "✨", price, oldPrice, imageUrl } = req.body;
  const numericPrice = Number(price);
  const numericOldPrice = oldPrice === undefined || oldPrice === null || oldPrice === "" ? null : Number(oldPrice);
  if (!String(name || "").trim() || String(name).length > 120 ||
      !String(description || "").trim() || String(description).length > 1000 ||
      !String(city || "").trim() || String(city).length > 120) {
    return res.status(400).json({ success: false, error: "Nome, descrição e cidade são obrigatórios." });
  }
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    return res.status(400).json({ success: false, error: "Informe um preço válido." });
  }
  if (imageUrl && !isHttpUrl(imageUrl)) {
    return res.status(400).json({ success: false, error: "Foto do produto inválida." });
  }
  if (numericOldPrice !== null && (!Number.isFinite(numericOldPrice) || numericOldPrice <= numericPrice)) {
    return res.status(400).json({ success: false, error: "O preço antigo precisa ser maior que o preço atual." });
  }

  try {
    const product = await prisma.$transaction(async transaction => {
      const owner = await transaction.user.findUnique({
        where: { id: req.userId },
        select: { id: true, vipUntil: true },
      });
      if (!owner) throw Object.assign(new Error("Usuário não encontrado."), { status: 404 });
      const count = await transaction.product.count({ where: { sellerId: owner.id } });
      if (!isVip(owner) && count >= 3) {
        throw Object.assign(new Error("O plano grátis permite até 3 produtos. Ative o VIP para publicar sem limite."), { status: 403, code: "FREE_PLAN_LIMIT" });
      }
      return transaction.product.create({
        data: {
          name: String(name).trim(),
          description: String(description).trim(),
          city: String(city).trim(),
          emoji: String(emoji).trim().slice(0, 8) || "✨",
          imageUrl: imageUrl || null,
          price: numericPrice,
          oldPrice: numericOldPrice,
          sellerId: owner.id,
        },
        include: { seller: { select: sellerSelect } },
      });
    });
    await notifyEveryone({
      senderId: req.userId,
      type: "product",
      productId: product.id,
      body: `${product.name} · ${product.city}`,
    });
    res.status(201).json({ success: true, data: { ...product, reserved: false, isVip: isVip(product.seller) } });
  } catch (error) {
    if (error.code === "FREE_PLAN_LIMIT") return res.status(error.status).json({ success: false, code: error.code, error: error.message });
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    console.error("Erro ao publicar produto:", error);
    res.status(500).json({ success: false, error: "Não foi possível publicar o produto." });
  }
}

export async function updateProduct(req, res) {
  if (!isValidId(req.params.id)) return res.status(400).json({ success: false, error: "ID de produto inválido." });
  const allowed = ["name", "description", "city", "emoji", "price", "oldPrice", "imageUrl"];
  const data = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
  if ("price" in data) data.price = Number(data.price);
  if ("oldPrice" in data) data.oldPrice = data.oldPrice === "" || data.oldPrice === null ? null : Number(data.oldPrice);
  if ("price" in data && (!Number.isFinite(data.price) || data.price <= 0) ||
      ("oldPrice" in data && data.oldPrice !== null && !Number.isFinite(data.oldPrice))) {
    return res.status(400).json({ success: false, error: "Revise os preços informados." });
  }
  if (data.imageUrl && !isHttpUrl(data.imageUrl)) {
    return res.status(400).json({ success: false, error: "Foto do produto inválida." });
  }
  try {
    const existing = await prisma.product.findUnique({ where: { id: Number(req.params.id) } });
    if (!existing) return res.status(404).json({ success: false, error: "Produto não encontrado." });
    if (existing.sellerId !== req.userId) return res.status(403).json({ success: false, error: "Você só pode editar suas próprias ofertas." });
    const updatedPrice = data.price ?? existing.price;
    const updatedOldPrice = data.oldPrice === undefined ? existing.oldPrice : data.oldPrice;
    if (updatedOldPrice !== null && updatedOldPrice <= updatedPrice) {
      return res.status(400).json({ success: false, error: "O preço antigo precisa ser maior que o preço atual." });
    }
    const product = await prisma.product.update({
      where: { id: existing.id },
      data,
      include: { seller: { select: sellerSelect } },
    });
    res.json({ success: true, data: { ...product, reserved: product.reservedById !== null, isVip: isVip(product.seller) } });
  } catch (error) {
    console.error("Erro ao atualizar produto:", error);
    res.status(500).json({ success: false, error: "Não foi possível atualizar o produto." });
  }
}

export async function deleteProduct(req, res) {
  if (!isValidId(req.params.id)) return res.status(400).json({ success: false, error: "ID de produto inválido." });
  try {
    const product = await prisma.product.findUnique({ where: { id: Number(req.params.id) } });
    if (!product) return res.status(404).json({ success: false, error: "Produto não encontrado." });
    if (product.sellerId !== req.userId) return res.status(403).json({ success: false, error: "Você só pode excluir suas próprias ofertas." });
    await prisma.product.delete({ where: { id: product.id } });
    res.json({ success: true, message: "Oferta excluída." });
  } catch (error) {
    console.error("Erro ao excluir produto:", error);
    res.status(500).json({ success: false, error: "Não foi possível excluir o produto." });
  }
}

export async function reserveProduct(req, res) {
  if (!isValidId(req.params.id)) return res.status(400).json({ success: false, error: "ID de produto inválido." });
  try {
    const product = await prisma.product.findUnique({ where: { id: Number(req.params.id) } });
    if (!product) return res.status(404).json({ success: false, error: "Produto não encontrado." });
    if (product.sellerId === req.userId) return res.status(400).json({ success: false, error: "Você não pode reservar sua própria oferta." });
    const result = await prisma.product.updateMany({
      where: { id: product.id, reservedById: null },
      data: { reservedById: req.userId },
    });
    if (!result.count) return res.status(409).json({ success: false, error: "Este produto já foi reservado." });
    const reservedProduct = await prisma.product.findUnique({
      where: { id: product.id },
      include: { seller: { select: sellerSelect } },
    });
    res.json({ success: true, data: { ...reservedProduct, reserved: true, isVip: isVip(reservedProduct.seller) } });
  } catch (error) {
    console.error("Erro ao reservar produto:", error);
    res.status(500).json({ success: false, error: "Não foi possível reservar o produto." });
  }
}
