import prisma from "../lib/prisma.js";
import { createNotification } from "./notificationController.js";

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";


// Buscar perfil do usuário
export const getUserProfile = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const currentUserId = req.userId;
    if (!id) return badRequest(res, "ID de usuário inválido.");
    const isOwnProfile = currentUserId === id;

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        // E-mail e telefone são privados: só o dono do perfil os recebe.
        ...(isOwnProfile ? { email: true } : {}),
        headline: true,
        bio: true,
        avatar: true,
        coverImage: true,
        location: true,
        website: true,
        ...(isOwnProfile ? { phone: true } : {}),
        isVerified: true,
        accountType: true,
        vipUntil: true,
        profileViews: true,
        company: {
          select: {
            id: true,
            name: true,
            logo: true,
          },
        },
        experiences: {
          orderBy: { startDate: "desc" },
        },
        educations: {
          orderBy: { startDate: "desc" },
        },
        skills: {
          include: {
            skill: true,
          },
        },
        posts: {
          take: 5,
          orderBy: { createdAt: "desc" },
          include: {
            _count: {
              select: {
                likes: true,
                comments: true,
              },
            },
          },
        },
        _count: {
          select: {
            sentConnections: {
              where: { status: "accepted" },
            },
            receivedConnections: {
              where: { status: "accepted" },
            },
            posts: true,
            followers: true,
            following: true,
          },
        },
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: "Usuário não encontrado",
      });
    }

    // Incrementar views se não for o próprio usuário
    if (!isOwnProfile) {
      await prisma.user.update({
        where: { id },
        data: { profileViews: { increment: 1 } },
      });
    }

    // Calcular total de conexões
    const totalConnections =
      user._count.sentConnections + user._count.receivedConnections;

    // Verificar se o usuário atual segue este perfil
    let isFollowing = false;
    if (!isOwnProfile) {
      const follow = await prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: currentUserId,
            followingId: id,
          },
        },
      });
      isFollowing = !!follow;
    }

    res.json({
      success: true,
      data: {
        ...user,
        connectionsCount: totalConnections,
        followersCount: user._count.followers,
        followingCount: user._count.following,
        isFollowing,
      },
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Atualizar perfil
export const updateProfile = async (req, res) => {
  try {
    const userId = req.userId;
    const limits = { name: 80, headline: 120, bio: 500, avatar: 2048, coverImage: 2048, location: 120, website: 2048, phone: 30 };
    const data = {};
    for (const [field, max] of Object.entries(limits)) {
      if (req.body[field] === undefined) continue;
      const value = cleanText(req.body[field], max);
      if (value === null) return badRequest(res, `Campo ${field} inválido.`);
      data[field] = value || null;
    }
    if (data.name !== undefined && (!data.name || data.name.length < 2)) {
      return badRequest(res, "Informe um nome válido.");
    }
    for (const field of ["avatar", "coverImage", "website"]) {
      if (data[field] && !isHttpUrl(data[field])) {
        return badRequest(res, "Use uma URL válida começando com http:// ou https://.");
      }
    }
    if (req.body.companyId !== undefined) {
      if (req.body.companyId === null) {
        data.companyId = null;
      } else {
        const companyId = parseId(req.body.companyId);
        if (!companyId) return badRequest(res, "Empresa inválida.");
        const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
        if (!company) return notFound(res, "Empresa não encontrada.");
        data.companyId = companyId;
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        headline: true,
        bio: true,
        avatar: true,
        coverImage: true,
        location: true,
        website: true,
        phone: true,
        accountType: true,
        vipUntil: true,
        company: true,
      },
    });

    res.json({ success: true, data: user });
  } catch (error) {
    serverError(res, error);
  }
};

// Adicionar experiência
export const addExperience = async (req, res) => {
  try {
    const userId = req.userId;
    const {
      title,
      companyName,
      location,
      description,
      startDate,
      endDate,
      isCurrent,
    } = req.body;

    const start = parseDate(startDate);
    const end = endDate ? parseDate(endDate) : null;
    if (!cleanText(title, 120) || !cleanText(companyName, 120) || !start || end === undefined || (end && end < start)) {
      return badRequest(res, "Informe cargo, empresa e datas válidas da experiência.");
    }
    const experience = await prisma.experience.create({
      data: {
        title: cleanText(title, 120),
        companyName: cleanText(companyName, 120),
        location: cleanText(location, 120),
        description: cleanText(description, 1000),
        startDate: start,
        endDate: end,
        isCurrent: !!isCurrent,
        userId,
      },
    });

    res.status(201).json({ success: true, data: experience });
  } catch (error) {
    serverError(res, error);
  }
};

// Atualizar experiência
export const updateExperience = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existing = await prisma.experience.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existing || existing.userId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    const data = {};
    for (const [field, max] of Object.entries({ title: 120, companyName: 120, location: 120, description: 1000 })) {
      if (req.body[field] !== undefined) data[field] = cleanText(req.body[field], max);
    }
    if (req.body.startDate !== undefined) {
      data.startDate = parseDate(req.body.startDate);
      if (!data.startDate) return badRequest(res, "Data de início inválida.");
    }
    if (req.body.endDate !== undefined) {
      data.endDate = req.body.endDate ? parseDate(req.body.endDate) : null;
      if (data.endDate === undefined) return badRequest(res, "Data de término inválida.");
    }
    if (req.body.isCurrent !== undefined) data.isCurrent = !!req.body.isCurrent;
    const experience = await prisma.experience.update({
      where: { id: parseInt(id) },
      data,
    });

    res.json({ success: true, data: experience });
  } catch (error) {
    serverError(res, error);
  }
};

// Deletar experiência
export const deleteExperience = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existing = await prisma.experience.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existing || existing.userId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    await prisma.experience.delete({
      where: { id: parseInt(id) },
    });

    res.json({ success: true, message: "Experiência deletada" });
  } catch (error) {
    serverError(res, error);
  }
};

// Adicionar educação
export const addEducation = async (req, res) => {
  try {
    const userId = req.userId;
    const { school, degree, fieldOfStudy, startDate, endDate, description } =
      req.body;

    const start = parseDate(startDate);
    const end = endDate ? parseDate(endDate) : null;
    if (!cleanText(school, 160) || !cleanText(degree, 160) || !start || end === undefined || (end && end < start)) {
      return badRequest(res, "Informe instituição, curso e datas válidas.");
    }
    const education = await prisma.education.create({
      data: {
        school: cleanText(school, 160),
        degree: cleanText(degree, 160),
        fieldOfStudy: cleanText(fieldOfStudy, 160),
        startDate: start,
        endDate: end,
        description: cleanText(description, 1000),
        userId,
      },
    });

    res.status(201).json({ success: true, data: education });
  } catch (error) {
    serverError(res, error);
  }
};

// Deletar educação
export const deleteEducation = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existing = await prisma.education.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existing || existing.userId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    await prisma.education.delete({
      where: { id: parseInt(id) },
    });

    res.json({ success: true, message: "Educação deletada" });
  } catch (error) {
    serverError(res, error);
  }
};

// Adicionar skill
export const addSkill = async (req, res) => {
  try {
    const userId = req.userId;
    const skillName = cleanText(req.body.skillName, 60);
    if (!skillName) return badRequest(res, "Informe o nome da habilidade.");

    // SQLite não suporta mode:"insensitive" no Prisma; o contains do
    // SQLite já ignora maiúsculas em ASCII, e conferimos a igualdade aqui.
    const candidates = await prisma.skill.findMany({
      where: { name: { contains: skillName } },
      take: 20,
    });
    let skill = candidates.find(
      candidate => candidate.name.toLowerCase() === skillName.toLowerCase(),
    );

    if (!skill) {
      skill = await prisma.skill.create({
        data: { name: skillName },
      });
    }

    // Adicionar ao usuário
    const userSkill = await prisma.userSkill.create({
      data: {
        userId,
        skillId: skill.id,
      },
      include: {
        skill: true,
      },
    });

    res.status(201).json({ success: true, data: userSkill });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "Skill já adicionada",
      });
    }
    serverError(res, error);
  }
};

// Remover skill
export const removeSkill = async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const userSkill = await prisma.userSkill.findUnique({
      where: { id: parseInt(id) },
    });

    if (!userSkill || userSkill.userId !== userId) {
      return res.status(403).json({ success: false, error: "Não autorizado" });
    }

    await prisma.userSkill.delete({
      where: { id: parseInt(id) },
    });

    res.json({ success: true, message: "Skill removida" });
  } catch (error) {
    serverError(res, error);
  }
};

// Buscar usuários (pesquisa)
export const searchUsers = async (req, res) => {
  try {
    const q = cleanText(req.query.q, 100);
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    if (!q) {
      return res.status(400).json({
        success: false,
        error: "Query de busca necessária",
      });
    }

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: q } },
          { headline: { contains: q } },
          { bio: { contains: q } },
        ],
      },
      select: {
        id: true,
        name: true,
        headline: true,
        avatar: true,
        location: true,
        isVerified: true,
        accountType: true,
        vipUntil: true,
        company: {
          select: {
            id: true,
            name: true,
            logo: true,
          },
        },
      },
      skip,
      take: limit,
    });

    const total = await prisma.user.count({
      where: {
        OR: [
          { name: { contains: q } },
          { headline: { contains: q } },
          { bio: { contains: q } },
        ],
      },
    });

    res.json({
      success: true,
      data: users,
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};
// Seguir usuário
export const followUser = async (req, res) => {
  try {
    const followerId = req.userId;
    const { id: followingId } = req.params;

    if (followerId === parseInt(followingId)) {
      return res
        .status(400)
        .json({ success: false, error: "Não pode seguir a si mesmo" });
    }

    const target = await prisma.user.findUnique({
      where: { id: parseInt(followingId) },
      select: { id: true },
    });
    if (!target) return notFound(res, "Usuário não encontrado.");

    const follow = await prisma.follow.create({
      data: {
        followerId,
        followingId: parseInt(followingId),
      },
    });

    // Notificar o usuário seguido
    await createNotification({
      recipientId: parseInt(followingId),
      senderId: followerId,
      type: "follow",
    });

    res.status(201).json({ success: true, data: follow });
  } catch (error) {
    if (error.code === "P2002") {
      return res
        .status(400)
        .json({ success: false, error: "Já segue este usuário" });
    }
    serverError(res, error);
  }
};

// Deixar de seguir usuário
export const unfollowUser = async (req, res) => {
  try {
    const followerId = req.userId;
    const { id: followingId } = req.params;

    await prisma.follow.delete({
      where: {
        followerId_followingId: {
          followerId,
          followingId: parseInt(followingId),
        },
      },
    });

    res.json({ success: true, message: "Deixou de seguir" });
  } catch (error) {
    if (error.code === "P2025") return notFound(res, "Você não segue este usuário.");
    serverError(res, error);
  }
};

// Buscar seguidores de um usuário
export const getFollowers = async (req, res) => {
  try {
    const { id } = req.params;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

    const followers = await prisma.follow.findMany({
      where: { followingId: parseInt(id) },
      include: {
        follower: {
          select: {
            id: true,
            name: true,
            headline: true,
            avatar: true,
            isVerified: true,
          },
        },
      },
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.follow.count({
      where: { followingId: parseInt(id) },
    });

    res.json({
      success: true,
      data: followers.map((f) => f.follower),
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Buscar quem o usuário segue
export const getFollowing = async (req, res) => {
  try {
    const { id } = req.params;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

    const following = await prisma.follow.findMany({
      where: { followerId: parseInt(id) },
      include: {
        following: {
          select: {
            id: true,
            name: true,
            headline: true,
            avatar: true,
            isVerified: true,
          },
        },
      },
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.follow.count({
      where: { followerId: parseInt(id) },
    });

    res.json({
      success: true,
      data: following.map((f) => f.following),
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Buscar posts de um usuário com filtro por tipo
// type: 'all' | 'media' | 'text'
export const getUserPosts = async (req, res) => {
  try {
    const { id } = req.params;
    const { type = "all" } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 12 });

    let whereClause = { authorId: parseInt(id) };

    if (type === "media") {
      whereClause = {
        ...whereClause,
        OR: [{ imageUrl: { not: null } }, { videoUrl: { not: null } }],
      };
    } else if (type === "text") {
      whereClause = {
        ...whereClause,
        imageUrl: null,
        videoUrl: null,
      };
    }

    const posts = await prisma.post.findMany({
      where: whereClause,
      include: {
        author: {
          select: { id: true, name: true, avatar: true, headline: true },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.post.count({ where: whereClause });

    res.json({
      success: true,
      data: posts,
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
  }
};
