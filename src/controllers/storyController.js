import prisma from "../lib/prisma.js";
import { isHttpUrl, serverError } from "../utils/http.js";

// Stories: foto que fica no ar por 24 horas.
export async function listStories(req, res) {
  try {
    const stories = await prisma.story.findMany({
      where: { expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 300,
      include: {
        user: { select: { id: true, name: true, avatar: true, headline: true, accountType: true } },
        _count: { select: { views: true, likes: true } },
        likes: { where: { userId: req.userId }, select: { id: true } },
      },
    });
    res.json({
      success: true,
      data: stories.map(story => ({
        ...story,
        viewsCount: story._count.views,
        likesCount: story._count.likes,
        likedByMe: story.likes.length > 0,
        likes: undefined,
        _count: undefined,
      })),
    });
  } catch (error) {
    return serverError(res, error);
  }
}

export async function createStory(req, res) {
  const { imageUrl, caption } = req.body || {};
  if (!imageUrl || !isHttpUrl(imageUrl)) {
    return res.status(400).json({ success: false, error: "Envie uma foto para o story." });
  }
  if (caption && String(caption).length > 120) {
    return res.status(400).json({ success: false, error: "Legenda muito longa (máx. 120)." });
  }
  try {
    const story = await prisma.story.create({
      data: {
        userId: req.userId,
        imageUrl,
        caption: caption ? String(caption).trim() : null,
        expiresAt: new Date(Date.now() + 24 * 3600000),
      },
      include: {
        user: { select: { id: true, name: true, avatar: true, headline: true, accountType: true } },
      },
    });
    res.status(201).json({ success: true, data: story });
  } catch (error) {
    return serverError(res, error);
  }
}

export async function deleteStory(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ success: false, error: "Story inválido." });
  }
  try {
    const story = await prisma.story.findUnique({ where: { id } });
    if (!story || story.userId !== req.userId) {
      return res.status(404).json({ success: false, error: "Story não encontrado." });
    }
    await prisma.story.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    return serverError(res, error);
  }
}

export async function viewStory(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: "Story inválido." });
  try {
    const story = await prisma.story.findUnique({ where: { id } });
    if (!story) return res.status(404).json({ success: false, error: "Story não encontrado." });
    if (story.userId !== req.userId) {
      await prisma.storyView.upsert({
        where: { storyId_userId: { storyId: id, userId: req.userId } },
        update: {},
        create: { storyId: id, userId: req.userId },
      });
    }
    res.json({ success: true });
  } catch (error) {
    return serverError(res, error);
  }
}

export async function toggleStoryLike(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: "Story inválido." });
  try {
    const story = await prisma.story.findUnique({ where: { id } });
    if (!story) return res.status(404).json({ success: false, error: "Story não encontrado." });
    const existing = await prisma.storyLike.findUnique({
      where: { storyId_userId: { storyId: id, userId: req.userId } },
    });
    if (existing) {
      await prisma.storyLike.delete({ where: { id: existing.id } });
      return res.json({ success: true, liked: false });
    }
    await prisma.storyLike.create({ data: { storyId: id, userId: req.userId } });
    res.json({ success: true, liked: true });
  } catch (error) {
    return serverError(res, error);
  }
}

// Só o dono vê quem assistiu/curtiu.
export async function storyViewers(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: "Story inválido." });
  try {
    const story = await prisma.story.findUnique({ where: { id } });
    if (!story || story.userId !== req.userId) {
      return res.status(404).json({ success: false, error: "Story não encontrado." });
    }
    const [views, likes] = await Promise.all([
      prisma.storyView.findMany({
        where: { storyId: id },
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, name: true, avatar: true, headline: true } } },
      }),
      prisma.storyLike.findMany({
        where: { storyId: id },
        select: { userId: true },
      }),
    ]);
    const likedIds = new Set(likes.map(like => like.userId));
    res.json({
      success: true,
      data: views.map(view => ({ ...view.user, viewedAt: view.createdAt, liked: likedIds.has(view.userId) })),
    });
  } catch (error) {
    return serverError(res, error);
  }
}
