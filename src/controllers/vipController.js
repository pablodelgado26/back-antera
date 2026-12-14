import prisma from "../lib/prisma.js";
import { paymentsConfigured } from "./paymentController.js";

const plans = {
  weekly: { days: 7, amount: 3 },
  monthly: { days: 30, amount: 12 },
};

function isVip(user) {
  return !!user?.vipUntil && new Date(user.vipUntil).getTime() > Date.now();
}

export async function getVipStatus(req, res) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, vipUntil: true },
    });
    if (!user) return res.status(404).json({ success: false, error: "Usuário não encontrado." });
    const subscription = await prisma.vipSubscription.findFirst({
      where: { userId: user.id, status: "active", expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" },
    });
    res.json({
      success: true,
      data: {
        isVip: isVip(user),
        vipUntil: user.vipUntil,
        subscription,
        plans: { weekly: { amount: 3, days: 7 }, monthly: { amount: 12, days: 30 } },
        demo: !paymentsConfigured(),
        paymentsConfigured: paymentsConfigured(),
      },
    });
  } catch (error) {
    console.error("Erro ao consultar assinatura VIP:", error);
    res.status(500).json({ success: false, error: "Não foi possível consultar a assinatura." });
  }
}

export async function subscribeVip(req, res) {
  const { plan, paymentMethod } = req.body;
  const selectedPlan = plans[plan];
  if (!selectedPlan) return res.status(400).json({ success: false, error: "Escolha o plano semanal ou mensal." });
  if (!["pix", "card"].includes(paymentMethod)) {
    return res.status(400).json({ success: false, error: "Escolha Pix ou cartão." });
  }

  try {
    const result = await prisma.$transaction(async transaction => {
      const user = await transaction.user.findUnique({
        where: { id: req.userId },
        select: { id: true, vipUntil: true },
      });
      if (!user) throw Object.assign(new Error("Usuário não encontrado."), { status: 404 });
      const now = new Date();
      const start = isVip(user) ? new Date(user.vipUntil) : now;
      const expiresAt = new Date(start.getTime() + selectedPlan.days * 86400000);
      const subscription = await transaction.vipSubscription.create({
        data: {
          userId: user.id,
          plan,
          paymentMethod,
          status: "active",
          startsAt: now,
          expiresAt,
        },
      });
      await transaction.user.update({
        where: { id: user.id },
        data: { vipUntil: expiresAt },
      });
      return { subscription, vipUntil: expiresAt };
    });

    res.status(201).json({
      success: true,
      data: { ...result, isVip: true, demo: true, charged: false },
      message: "Assinatura demonstrativa ativada; nenhuma cobrança foi realizada.",
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    console.error("Erro ao ativar assinatura VIP:", error);
    res.status(500).json({ success: false, error: "Não foi possível ativar a assinatura." });
  }
}

export async function cancelVip(req, res) {
  try {
    const now = new Date();
    const result = await prisma.$transaction(async transaction => {
      const user = await transaction.user.findUnique({
        where: { id: req.userId },
        select: { id: true },
      });
      if (!user) throw Object.assign(new Error("Usuário não encontrado."), { status: 404 });
      await transaction.vipSubscription.updateMany({
        where: { userId: user.id, status: "active" },
        data: { status: "canceled", canceledAt: now },
      });
      return transaction.user.update({
        where: { id: user.id },
        data: { vipUntil: null },
        select: { id: true, vipUntil: true },
      });
    });
    res.json({ success: true, data: { ...result, isVip: false } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    console.error("Erro ao cancelar assinatura VIP:", error);
    res.status(500).json({ success: false, error: "Não foi possível cancelar a assinatura." });
  }
}

// Plano Empresa: perfil de empresa com vagas e produtos em destaque.
// Por enquanto ativação demonstrativa/fundadora; na Play Store a cobrança
// será via Google Play Billing (assinatura), que chamará esta ativação.
export async function activateCompanyPlan(req, res) {
  const days = [30, 90].includes(req.body?.days) ? req.body.days : 30;
  try {
    const result = await prisma.$transaction(async transaction => {
      const user = await transaction.user.findUnique({
        where: { id: req.userId },
        select: { id: true, accountType: true, companyPlanUntil: true },
      });
      if (!user) throw Object.assign(new Error("Usuário não encontrado."), { status: 404 });
      const now = new Date();
      const current = user.companyPlanUntil && new Date(user.companyPlanUntil) > now
        ? new Date(user.companyPlanUntil)
        : now;
      const until = new Date(current.getTime() + days * 86400000);
      await transaction.user.update({
        where: { id: user.id },
        data: { companyPlanUntil: until, accountType: "Empresa/vendedor" },
      });
      await transaction.job.updateMany({
        where: { postedById: user.id, isActive: true },
        data: { featuredUntil: until },
      });
      await transaction.product.updateMany({
        where: { sellerId: user.id },
        data: { featuredUntil: until },
      });
      return { companyPlanUntil: until };
    });
    res.status(201).json({ success: true, data: { ...result, demo: true, charged: false } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    console.error("Erro ao ativar Plano Empresa:", error);
    res.status(500).json({ success: false, error: "Não foi possível ativar o Plano Empresa." });
  }
}
