import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ============================================================
// Função utilitária para criar notificações (usada internamente)
// ============================================================
export const createNotification = async ({
  recipientId,
  senderId,
  type,
  postId = null,
  commentId = null,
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
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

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
      take: parseInt(limit),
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
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
  }
};
