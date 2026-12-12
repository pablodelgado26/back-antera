import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import prisma from "../lib/prisma.js";
import { serverError } from "../utils/http.js";

// Pagamento VIP via Pix (Mercado Pago).
// Configuração no .env do back-end:
//   MERCADO_PAGO_ACCESS_TOKEN=APP_USR-... (ou TEST-... para testes)
//   MERCADO_PAGO_WEBHOOK_SECRET=... (opcional, recomendado em produção)
//   PUBLIC_API_URL=https://seu-dominio.com (opcional; usado no webhook)
// Sem o token, o checkout responde 503 e o app mantém o modo demonstrativo.

export const VIP_PLANS = {
  weekly: { days: 7, amount: 3, label: "VIP semanal" },
  monthly: { days: 30, amount: 12, label: "VIP mensal" },
};

const MP_API = "https://api.mercadopago.com";

export function paymentsConfigured() {
  return !!process.env.MERCADO_PAGO_ACCESS_TOKEN;
}

async function mpRequest(path, options = {}) {
  const response = await fetch(`${MP_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.MERCADO_PAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body?.message || "Erro no Mercado Pago.");
    error.status = response.status;
    error.mpBody = body;
    throw error;
  }
  return body;
}

function isVip(user) {
  return !!user?.vipUntil && new Date(user.vipUntil).getTime() > Date.now();
}

// Ativa/renova o VIP uma única vez por pagamento aprovado.
async function activateVipForPayment(payment) {
  const plan = VIP_PLANS[payment.plan];
  if (!plan || payment.status === "approved") return payment;
  return prisma.$transaction(async transaction => {
    const current = await transaction.payment.findUnique({ where: { id: payment.id } });
    if (!current || current.status === "approved") return current;
    const user = await transaction.user.findUnique({
      where: { id: current.userId },
      select: { id: true, vipUntil: true },
    });
    if (!user) return current;
    const now = new Date();
    const start = isVip(user) ? new Date(user.vipUntil) : now;
    const expiresAt = new Date(start.getTime() + plan.days * 86400000);
    await transaction.vipSubscription.create({
      data: {
        userId: user.id,
        plan: current.plan,
        paymentMethod: "pix",
        status: "active",
        startsAt: now,
        expiresAt,
      },
    });
    await transaction.user.update({ where: { id: user.id }, data: { vipUntil: expiresAt } });
    return transaction.payment.update({
      where: { id: current.id },
      data: { status: "approved", paidAt: now },
    });
  });
}

async function syncPaymentStatus(payment) {
  if (!payment.mpPaymentId || payment.status === "approved") return payment;
  const mp = await mpRequest(`/v1/payments/${payment.mpPaymentId}`);
  if (mp.status === "approved") return activateVipForPayment(payment);
  const status = ["rejected", "cancelled", "refunded", "charged_back"].includes(mp.status)
    ? mp.status
    : "pending";
  if (status !== payment.status) {
    return prisma.payment.update({ where: { id: payment.id }, data: { status } });
  }
  return payment;
}

export async function createPixCheckout(req, res) {
  const planKey = req.body?.plan;
  const plan = VIP_PLANS[planKey];
  if (!plan) return res.status(400).json({ success: false, error: "Escolha o plano semanal ou mensal." });
  if (!paymentsConfigured()) {
    return res.status(503).json({
      success: false,
      code: "PAYMENTS_NOT_CONFIGURED",
      error: "Pagamento ainda não configurado no servidor.",
    });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, name: true, email: true },
    });
    if (!user) return res.status(404).json({ success: false, error: "Usuário não encontrado." });

    const payment = await prisma.payment.create({
      data: { userId: user.id, plan: planKey, amount: plan.amount, status: "pending" },
    });

    const publicUrl = (process.env.PUBLIC_API_URL || "").replace(/\/$/, "");
    const mp = await mpRequest("/v1/payments", {
      method: "POST",
      headers: { "X-Idempotency-Key": randomUUID() },
      body: JSON.stringify({
        transaction_amount: plan.amount,
        description: `Reserva Chat ${plan.label}`,
        payment_method_id: "pix",
        external_reference: String(payment.id),
        ...(publicUrl ? { notification_url: `${publicUrl}/api/vip/webhook` } : {}),
        payer: { email: user.email, first_name: user.name.split(" ")[0] },
      }),
    });

    const pix = mp.point_of_interaction?.transaction_data || {};
    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        mpPaymentId: String(mp.id),
        qrCode: pix.qr_code || null,
        qrCodeBase64: pix.qr_code_base64 || null,
        ticketUrl: pix.ticket_url || null,
        expiresAt: mp.date_of_expiration ? new Date(mp.date_of_expiration) : null,
      },
    });

    return res.status(201).json({
      success: true,
      data: {
        paymentId: updated.id,
        plan: planKey,
        amount: plan.amount,
        status: updated.status,
        qrCode: updated.qrCode,
        qrCodeBase64: updated.qrCodeBase64,
        ticketUrl: updated.ticketUrl,
        expiresAt: updated.expiresAt,
      },
    });
  } catch (error) {
    console.error("Erro ao criar cobrança Pix:", error.mpBody || error.message);
    return res.status(502).json({ success: false, error: "Não foi possível gerar o Pix agora. Tente de novo." });
  }
}

export async function getPaymentStatus(req, res) {
  const paymentId = Number(req.params.paymentId);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ success: false, error: "Pagamento inválido." });
  }
  try {
    let payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.userId !== req.userId) {
      return res.status(404).json({ success: false, error: "Pagamento não encontrado." });
    }
    if (paymentsConfigured() && payment.status === "pending") {
      try {
        payment = await syncPaymentStatus(payment);
      } catch (error) {
        console.error("Erro ao consultar pagamento:", error.message);
      }
    }
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { vipUntil: true },
    });
    return res.json({
      success: true,
      data: {
        paymentId: payment.id,
        status: payment.status,
        isVip: isVip(user),
        vipUntil: user?.vipUntil || null,
      },
    });
  } catch (error) {
    return serverError(res, error);
  }
}

function validWebhookSignature(req) {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  if (!secret) return true; // sem segredo configurado, aceita (dev)
  const signature = req.get("x-signature") || "";
  const requestId = req.get("x-request-id") || "";
  const parts = Object.fromEntries(
    signature.split(",").map(part => part.trim().split("=").map(value => value.trim())),
  );
  const dataId = req.query["data.id"] || req.body?.data?.id || "";
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Webhook do Mercado Pago: confirma o pagamento e ativa o VIP.
// Sempre responde 200 rápido para o MP não reenviar sem parar.
export async function mercadoPagoWebhook(req, res) {
  try {
    if (!validWebhookSignature(req)) return res.status(401).json({ success: false });
    const mpPaymentId = req.body?.data?.id || req.query["data.id"];
    const type = req.body?.type || req.query.type;
    if (mpPaymentId && (!type || type === "payment") && paymentsConfigured()) {
      const payment = await prisma.payment.findFirst({
        where: { mpPaymentId: String(mpPaymentId) },
      });
      if (payment && payment.status === "pending") await syncPaymentStatus(payment);
    }
  } catch (error) {
    console.error("Erro no webhook Mercado Pago:", error.message);
  }
  return res.json({ success: true });
}
