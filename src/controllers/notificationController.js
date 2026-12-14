import prisma from "../lib/prisma.js";
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";


// ============================================================
// Função utilitária para criar notificações (usada internamente)
// ============================================================
export const createNotification = async ({
  recipientId,
  senderId,
  type,
  postId = null,
  commentId = null,
  jobId = null,
  productId = null,
  body = null,
}) => {
  // Não notifica o próprio usuário
  if (recipientId === senderId) return;

  try {
    await prisma.notification.create({
      data: {
        recipientId,
        senderId,
        type,
        postId,
        commentId,
        jobId,
        productId,
        body,
      },
    });
  } catch (error) {
    // Falha silenciosa para não interromper a ação principal
    console.error("Erro ao criar notificação:", error.message);
  }
};

// ============================================================
// Buscar notificações do usuário autenticado
// ============================================================
export const getNotifications = async (req, res) => {
  try {
    const userId = req.userId;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

    const notifications = await prisma.notification.findMany({
      where: { recipientId: userId },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    });

    const total = await prisma.notification.count({
      where: { recipientId: userId },
    });
    const unreadCount = await prisma.notification.count({
      where: { recipientId: userId, isRead: false },
    });

    res.json({
      success: true,
      data: notifications,
      unreadCount,
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// ============================================================
// Contar notificações não lidas
// ============================================================
export const getUnreadCount = async (req, res) => {
  try {
    const userId = req.userId;

    const count = await prisma.notification.count({
      where: { recipientId: userId, isRead: false },
    });

    res.json({ success: true, data: { unreadCount: count } });
  } catch (error) {
    serverError(res, error);
  }
};

// ============================================================
// Marcar uma notificação como lida
// ============================================================
export const markAsRead = async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const notification = await prisma.notification.findUnique({
      where: { id: parseInt(id) },
    });

    if (!notification || notification.recipientId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    await prisma.notification.update({
      where: { id: parseInt(id) },
      data: { isRead: true },
    });

    res.json({ success: true, message: "Notificação marcada como lida" });
  } catch (error) {
    serverError(res, error);
  }
};

// ============================================================
// Marcar todas as notificações como lidas
// ============================================================
export const markAllAsRead = async (req, res) => {
  try {
    const userId = req.userId;

    await prisma.notification.updateMany({
      where: { recipientId: userId, isRead: false },
      data: { isRead: true },
    });

    res.json({
      success: true,
      message: "Todas as notificações marcadas como lidas",
    });
  } catch (error) {
    serverError(res, error);
  }
};

// ============================================================
// Deletar uma notificação
// ============================================================
export const deleteNotification = async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const notification = await prisma.notification.findUnique({
      where: { id: parseInt(id) },
    });

    if (!notification || notification.recipientId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    await prisma.notification.delete({ where: { id: parseInt(id) } });

    res.json({ success: true, message: "Notificação deletada" });
  } catch (error) {
    serverError(res, error);
  }
};

// Avisa os outros usuários sobre vaga/produto novo (limite de segurança).
export const notifyEveryone = async ({ senderId, type, jobId = null, productId = null, body = null }) => {
  try {
    const recipients = await prisma.user.findMany({
      where: { id: { not: senderId } },
      select: { id: true },
      take: 500,
    });
    if (!recipients.length) return;
    await prisma.notification.createMany({
      data: recipients.map(recipient => ({
        recipientId: recipient.id,
        senderId,
        type,
        jobId,
        productId,
        body,
      })),
    });
  } catch (error) {
    console.error("Erro ao notificar usuários:", error.message);
  }
};
