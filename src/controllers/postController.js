import prisma from "../lib/prisma.js";
import { createNotification } from "./notificationController.js";
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";


// Criar post
export const createPost = async (req, res) => {
  try {
    const userId = req.userId;
    const content = cleanText(req.body.content, 2000) || "";
    const imageUrl = req.body.imageUrl || null;
    const videoUrl = req.body.videoUrl || null;
    if ((imageUrl && !isHttpUrl(imageUrl)) || (videoUrl && !isHttpUrl(videoUrl))) {
      return badRequest(res, "Imagem/vídeo precisam ser URLs http(s) válidas.");
    }

    // Exige pelo menos conteúdo, imagem ou vídeo
    if (!content && !imageUrl && !videoUrl) {
      return res.status(400).json({
        success: false,
        error: "A publicação deve ter texto, imagem ou vídeo",
      });
    }

    const post = await prisma.post.create({
      data: {
        content,
        imageUrl,
        videoUrl,
        authorId: userId,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        likes: true,
        comments: true,
      },
    });

    res.status(201).json({ success: true, data: post });
  } catch (error) {
    serverError(res, error);
  }
};

// Listar todos os posts (Feed)
export const getAllPosts = async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    const posts = await prisma.post.findMany({
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
        likes: {
          select: {
            id: true,
            userId: true,
          },
        },
        comments: {
          include: {
            author: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 3,
        },
        _count: {
          select: {
            likes: true,
            comments: true,
          },
        },
      },
    });

    const total = await prisma.post.count();

    res.json({
      success: true,
      data: posts,
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Buscar post por ID
export const getPostById = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return badRequest(res, "ID de publicação inválido.");

    const post = await prisma.post.update({
      where: { id },
      data: { viewsCount: { increment: 1 } },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
            bio: true,
          },
        },
        likes: {
          select: {
            id: true,
            userId: true,
            user: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
        },
        comments: {
          include: {
            author: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
        _count: {
          select: {
            likes: true,
            comments: true,
          },
        },
      },
    });

    res.json({ success: true, data: post });
  } catch (error) {
    if (error.code === "P2025") return notFound(res, "Publicação não encontrada.");
    serverError(res, error);
  }
};

// Atualizar post
export const updatePost = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const data = {};
    if (req.body.content !== undefined) data.content = cleanText(req.body.content, 2000) || "";
    for (const field of ["imageUrl", "videoUrl"]) {
      if (req.body[field] !== undefined) {
        if (req.body[field] && !isHttpUrl(req.body[field])) {
          return badRequest(res, "Imagem/vídeo precisam ser URLs http(s) válidas.");
        }
        data[field] = req.body[field] || null;
      }
    }

    // Verificar se o usuário é o autor
    const existingPost = await prisma.post.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existingPost || existingPost.authorId !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    const post = await prisma.post.update({
      where: { id: parseInt(id) },
      data,
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
          },
        },
      },
    });

    res.json({ success: true, data: post });
  } catch (error) {
    serverError(res, error);
  }
};

// Deletar post
export const deletePost = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existingPost = await prisma.post.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existingPost || existingPost.authorId !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    await prisma.post.delete({
      where: { id: parseInt(id) },
    });

    res.json({ success: true, message: "Post deletado com sucesso" });
  } catch (error) {
    serverError(res, error);
  }
};

// Curtir/Descurtir post
export const toggleLike = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const targetPost = await prisma.post.findUnique({
      where: { id: parseInt(id) },
      select: { id: true, authorId: true },
    });
    if (!targetPost) return notFound(res, "Publicação não encontrada.");

    const existingLike = await prisma.like.findUnique({
      where: {
        postId_userId: {
          postId: parseInt(id),
          userId: userId,
        },
      },
    });

    if (existingLike) {
      await prisma.like.delete({
        where: { id: existingLike.id },
      });
      return res.json({ success: true, liked: false });
    }

    await prisma.like.create({
      data: {
        postId: parseInt(id),
        userId: userId,
      },
    });

    await createNotification({
      recipientId: targetPost.authorId,
      senderId: userId,
      type: "like",
      postId: parseInt(id),
    });

    res.json({ success: true, liked: true });
  } catch (error) {
    serverError(res, error);
  }
};

// Adicionar comentário
export const addComment = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const content = cleanText(req.body.content, 500);
    if (!content) return badRequest(res, "Escreva um comentário antes de enviar.");
    const targetPost = await prisma.post.findUnique({
      where: { id: parseInt(id) },
      select: { id: true, authorId: true },
    });
    if (!targetPost) return notFound(res, "Publicação não encontrada.");

    const comment = await prisma.comment.create({
      data: {
        content,
        postId: parseInt(id),
        authorId: userId,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
    });

    await createNotification({
        recipientId: targetPost.authorId,
        senderId: userId,
        type: "comment",
        postId: parseInt(id),
        commentId: comment.id,
        body: content.length > 80 ? content.substring(0, 80) + "..." : content,
      });

    res.status(201).json({ success: true, data: comment });
  } catch (error) {
    serverError(res, error);
  }
};

// Deletar comentário
export const deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = req.userId;

    const comment = await prisma.comment.findUnique({
      where: { id: parseInt(commentId) },
      include: { post: { select: { authorId: true } } },
    });

    if (!comment || (comment.authorId !== userId && comment.post.authorId !== userId)) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    await prisma.comment.delete({
      where: { id: parseInt(commentId) },
    });

    res.json({ success: true, message: "Comentário deletado" });
  } catch (error) {
    serverError(res, error);
  }
};
