import { PrismaClient } from "@prisma/client";
import { createNotification } from "./notificationController.js";

const prisma = new PrismaClient();

// Buscar ou criar conversa
export const getOrCreateConversation = async (req, res) => {
  try {
    const userId = req.userId;
    const { otherUserId } = req.params;
    const otherId = Number(otherUserId);
    if (!Number.isInteger(otherId) || otherId <= 0 || otherId === userId) {
      return res.status(400).json({ success: false, error: "Destinatário inválido." });
    }
    const otherUser = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true } });
    if (!otherUser) return res.status(404).json({ success: false, error: "Destinatário não encontrado." });

    // Garantir ordem consistente dos IDs
    const [smallerId, biggerId] =
      userId < otherId ? [userId, otherId] : [otherId, userId];

    let conversation = await prisma.conversation.findFirst({
      where: {
        OR: [
          { user1Id: smallerId, user2Id: biggerId },
          { user1Id: biggerId, user2Id: smallerId },
        ],
      },
      include: {
        user1: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        user2: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: {
          user1Id: smallerId,
          user2Id: biggerId,
        },
        include: {
          user1: {
            select: {
              id: true,
              name: true,
              avatar: true,
              headline: true,
            },
          },
          user2: {
            select: {
              id: true,
              name: true,
              avatar: true,
              headline: true,
            },
          },
          messages: true,
        },
      });
    }

    res.json({ success: true, data: conversation });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Listar conversas do usuário
export const getUserConversations = async (req, res) => {
  try {
    const userId = req.userId;

    const conversations = await prisma.conversation.findMany({
      where: {
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      include: {
        user1: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        user2: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        _count: {
          select: {
            messages: {
              where: {
                receiverId: userId,
                isRead: false,
              },
            },
          },
        },
      },
      orderBy: {
        lastMessageAt: "desc",
      },
    });

    // Formatar para incluir o outro usuário
    const formattedConversations = conversations.map((conv) => {
      const otherUser = conv.user1Id === userId ? conv.user2 : conv.user1;
      return {
        ...conv,
        otherUser,
        unreadCount: conv._count.messages,
      };
    });

    res.json({ success: true, data: formattedConversations });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Enviar mensagem
export const sendMessage = async (req, res) => {
  try {
    const userId = req.userId;
    const { conversationId } = req.params;
    const { content, receiverId } = req.body;
    const parsedConversationId = Number(conversationId);
    const parsedReceiverId = Number(receiverId);
    const normalizedContent = String(content || "").trim();

    if (!Number.isInteger(parsedConversationId) || parsedConversationId <= 0 ||
        !Number.isInteger(parsedReceiverId) || parsedReceiverId <= 0 ||
        !normalizedContent || normalizedContent.length > 2000) {
      return res.status(400).json({ success: false, error: "Informe uma conversa, destinatário e mensagem válidos." });
    }
    const conversation = await prisma.conversation.findUnique({
      where: { id: parsedConversationId },
      select: { id: true, user1Id: true, user2Id: true },
    });
    if (!conversation || ![conversation.user1Id, conversation.user2Id].includes(userId)) {
      return res.status(404).json({ success: false, error: "Conversa não encontrada." });
    }
    const expectedReceiverId = conversation.user1Id === userId ? conversation.user2Id : conversation.user1Id;
    if (parsedReceiverId !== expectedReceiverId) {
      return res.status(400).json({ success: false, error: "Destinatário não pertence a esta conversa." });
    }

    const message = await prisma.message.create({
      data: {
        content: normalizedContent,
        conversationId: parsedConversationId,
        senderId: userId,
        receiverId: parsedReceiverId,
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
    });

    // Atualizar timestamp da conversa
    await prisma.conversation.update({
      where: { id: parsedConversationId },
      data: { lastMessageAt: new Date() },
    });

    // Notificar o destinatário
    await createNotification({
      recipientId: parsedReceiverId,
      senderId: userId,
      type: "message",
      body: normalizedContent.length > 80 ? normalizedContent.substring(0, 80) + "..." : normalizedContent,
    });

    res.status(201).json({ success: true, data: message });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Buscar mensagens de uma conversa
export const getConversationMessages = async (req, res) => {
  try {
    const userId = req.userId;
    const { conversationId } = req.params;
    const { page = 1, limit = 50 } = req.query;
    const skip = (page - 1) * limit;
    const parsedConversationId = Number(conversationId);
    if (!Number.isInteger(parsedConversationId) || parsedConversationId <= 0) {
      return res.status(400).json({ success: false, error: "ID de conversa inválido." });
    }
    const conversation = await prisma.conversation.findUnique({
      where: { id: parsedConversationId },
      select: { user1Id: true, user2Id: true },
    });
    if (!conversation || ![conversation.user1Id, conversation.user2Id].includes(userId)) {
      return res.status(404).json({ success: false, error: "Conversa não encontrada." });
    }

    const messages = await prisma.message.findMany({
      where: { conversationId: parsedConversationId },
      skip: parseInt(skip),
      take: parseInt(limit),
      orderBy: { createdAt: "desc" },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
    });

    // Marcar como lidas as mensagens recebidas
    await prisma.message.updateMany({
      where: {
        conversationId: parsedConversationId,
        receiverId: userId,
        isRead: false,
      },
      data: { isRead: true },
    });

    const total = await prisma.message.count({
      where: { conversationId: parsedConversationId },
    });

    res.json({
      success: true,
      data: messages.reverse(), // Ordem cronológica
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Marcar mensagens como lidas
export const markAsRead = async (req, res) => {
  try {
    const userId = req.userId;
    const { conversationId } = req.params;
    const parsedConversationId = Number(conversationId);
    if (!Number.isInteger(parsedConversationId) || parsedConversationId <= 0) {
      return res.status(400).json({ success: false, error: "ID de conversa inválido." });
    }
    const conversation = await prisma.conversation.findUnique({
      where: { id: parsedConversationId },
      select: { user1Id: true, user2Id: true },
    });
    if (!conversation || ![conversation.user1Id, conversation.user2Id].includes(userId)) {
      return res.status(404).json({ success: false, error: "Conversa não encontrada." });
    }

    await prisma.message.updateMany({
      where: {
        conversationId: parsedConversationId,
        receiverId: userId,
        isRead: false,
      },
      data: { isRead: true },
    });

    res.json({ success: true, message: "Mensagens marcadas como lidas" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Contador de mensagens não lidas
export const getUnreadCount = async (req, res) => {
  try {
    const userId = req.userId;

    const count = await prisma.message.count({
      where: {
        receiverId: userId,
        isRead: false,
      },
    });

    res.json({ success: true, data: { unreadCount: count } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
