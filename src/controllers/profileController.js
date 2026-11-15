import { PrismaClient } from "@prisma/client";
import { createNotification } from "./notificationController.js";

const prisma = new PrismaClient();

// Buscar perfil do usuário
export const getUserProfile = async (req, res) => {
  try {
    const { id } = req.params;
    const currentUserId = req.user?.userId;

    const user = await prisma.user.findUnique({
      where: { id: parseInt(id) },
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
    if (currentUserId && currentUserId !== parseInt(id)) {
      await prisma.user.update({
        where: { id: parseInt(id) },
        data: { profileViews: { increment: 1 } },
      });
    }

    // Calcular total de conexões
    const totalConnections =
      user._count.sentConnections + user._count.receivedConnections;

    // Verificar se o usuário atual segue este perfil
    let isFollowing = false;
    if (currentUserId && currentUserId !== parseInt(id)) {
      const follow = await prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: currentUserId,
            followingId: parseInt(id),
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
    res.status(500).json({ success: false, error: error.message });
  }
};

// Atualizar perfil
export const updateProfile = async (req, res) => {
  try {
    const userId = req.userId;
    const {
      name,
      headline,
      bio,
      avatar,
      coverImage,
      location,
      website,
      phone,
      companyId,
    } = req.body;

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        name,
        headline,
        bio,
        avatar,
        coverImage,
        location,
        website,
        phone,
        ...(companyId && { companyId: parseInt(companyId) }),
      },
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
    res.status(500).json({ success: false, error: error.message });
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

    const experience = await prisma.experience.create({
      data: {
        title,
        companyName,
        location,
        description,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
        isCurrent,
        userId,
      },
    });

    res.status(201).json({ success: true, data: experience });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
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

    const experience = await prisma.experience.update({
      where: { id: parseInt(id) },
      data: req.body,
    });

    res.json({ success: true, data: experience });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
  }
};

// Adicionar educação
export const addEducation = async (req, res) => {
  try {
    const userId = req.userId;
    const { school, degree, fieldOfStudy, startDate, endDate, description } =
      req.body;

    const education = await prisma.education.create({
      data: {
        school,
        degree,
        fieldOfStudy,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
        description,
        userId,
      },
    });

    res.status(201).json({ success: true, data: education });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
  }
};

// Adicionar skill
export const addSkill = async (req, res) => {
  try {
    const userId = req.userId;
    const { skillName } = req.body;

    // Buscar ou criar skill
    let skill = await prisma.skill.findFirst({
      where: { name: { equals: skillName, mode: "insensitive" } },
    });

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
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
  }
};

// Buscar usuários (pesquisa)
export const searchUsers = async (req, res) => {
  try {
    const { q, page = 1, limit = 10 } = req.query;
    const skip = (page - 1) * limit;

    if (!q) {
      return res.status(400).json({
        success: false,
        error: "Query de busca necessária",
      });
    }

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { headline: { contains: q, mode: "insensitive" } },
          { bio: { contains: q, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        headline: true,
        avatar: true,
        location: true,
        isVerified: true,
        company: {
          select: {
            id: true,
            name: true,
            logo: true,
          },
        },
      },
      skip: parseInt(skip),
      take: parseInt(limit),
    });

    const total = await prisma.user.count({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { headline: { contains: q, mode: "insensitive" } },
          { bio: { contains: q, mode: "insensitive" } },
        ],
      },
    });

    res.json({
      success: true,
      data: users,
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
    res.status(500).json({ success: false, error: error.message });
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
    res.status(500).json({ success: false, error: error.message });
  }
};

// Buscar seguidores de um usuário
export const getFollowers = async (req, res) => {
  try {
    const { id } = req.params;
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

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
      take: parseInt(limit),
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.follow.count({
      where: { followingId: parseInt(id) },
    });

    res.json({
      success: true,
      data: followers.map((f) => f.follower),
      pagination: { page: parseInt(page), limit: parseInt(limit), total },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Buscar quem o usuário segue
export const getFollowing = async (req, res) => {
  try {
    const { id } = req.params;
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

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
      take: parseInt(limit),
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.follow.count({
      where: { followerId: parseInt(id) },
    });

    res.json({
      success: true,
      data: following.map((f) => f.following),
      pagination: { page: parseInt(page), limit: parseInt(limit), total },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Buscar posts de um usuário com filtro por tipo
// type: 'all' | 'media' | 'text'
export const getUserPosts = async (req, res) => {
  try {
    const { id } = req.params;
    const { type = "all", page = 1, limit = 12 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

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
      take: parseInt(limit),
      orderBy: { createdAt: "desc" },
    });

    const total = await prisma.post.count({ where: whereClause });

    res.json({
      success: true,
      data: posts,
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
