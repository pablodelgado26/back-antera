import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const isVip = user =>
  !!user?.vipUntil && new Date(user.vipUntil).getTime() > Date.now();

// Criar vaga
export const createJob = async (req, res) => {
  try {
    const {
      title,
      companyName,
      description,
      location,
      city,
      jobType,
      workplaceType,
      mode,
      salaryRange,
      salary,
      requirements,
      benefits,
      externalApplicationUrl,
      expiresAt,
    } = req.body;
    const userId = req.userId;

    if (!String(title || "").trim() || !String(companyName || "").trim() ||
        !String(description || "").trim() || !String(city || location || "").trim()) {
      return res.status(400).json({
        success: false,
        error: "Cargo, empresa, cidade e descrição são obrigatórios.",
      });
    }

    const job = await prisma.$transaction(async transaction => {
      const owner = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, vipUntil: true },
      });
      if (!owner) throw Object.assign(new Error("Usuário não encontrado."), { status: 404 });
      const count = await transaction.job.count({ where: { postedById: userId } });
      if (!isVip(owner) && count >= 3) {
        throw Object.assign(new Error("O plano grátis permite até 3 vagas. Ative o VIP para publicar sem limite."), { status: 403, code: "FREE_PLAN_LIMIT" });
      }
      return transaction.job.create({
        data: {
          title: String(title).trim(),
          companyName: String(companyName).trim(),
          description: String(description).trim(),
          location: String(city || location).trim(),
          jobType: jobType || "CLT",
          workplaceType: mode || workplaceType || "Presencial",
          salaryRange: salary || salaryRange || null,
          requirements,
          benefits,
          externalApplicationUrl,
          companyId: null,
          postedById: userId,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
        },
        include: {
          company: true,
          postedBy: {
            select: {
              id: true,
              name: true,
              avatar: true,
              headline: true,
              vipUntil: true,
            },
          },
          applications: true,
          bookmarks: { where: { userId }, select: { id: true } },
        },
      });
    });

    res.status(201).json({
      success: true,
      data: {
        ...job,
        city: job.location,
        mode: job.workplaceType,
        salary: job.salaryRange,
        saved: false,
        isVip: isVip(job.postedBy),
      },
    });
  } catch (error) {
    if (error.code === "FREE_PLAN_LIMIT") {
      return res.status(error.status).json({ success: false, code: error.code, error: error.message });
    }
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    console.error("Erro ao criar vaga:", error);
    res.status(500).json({ success: false, error: error.message });
  }
};

// Listar vagas
export const getAllJobs = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      jobType,
      workplaceType,
      location,
      search,
      saved,
    } = req.query;
    const skip = (page - 1) * limit;

    const where = {
      isActive: true,
      ...(jobType && { jobType }),
      ...(workplaceType && { workplaceType }),
      ...(location && {
        location: { contains: location },
      }),
      ...(search && {
        OR: [
          { title: { contains: search } },
          { description: { contains: search } },
          { companyName: { contains: search } },
          { location: { contains: search } },
          { postedBy: { is: { name: { contains: search } } } },
        ],
      }),
      ...(saved === "true" && {
        bookmarks: { some: { userId: req.userId } },
      }),
    };

    const jobs = await prisma.job.findMany({
      where,
      skip: parseInt(skip),
      take: parseInt(limit),
      orderBy: [{ createdAt: "desc" }],
      include: {
        company: true,
        postedBy: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
            vipUntil: true,
          },
        },
        applications: {
          where: { candidateUserId: req.userId },
          select: { id: true },
        },
        bookmarks: {
          where: { userId: req.userId },
          select: { id: true },
        },
        _count: { select: { applications: true } },
      },
    });

    const total = await prisma.job.count({ where });
    jobs.sort((a, b) => Number(isVip(b.postedBy)) - Number(isVip(a.postedBy)) || b.createdAt - a.createdAt);

    res.json({
      success: true,
      data: jobs.map(job => ({
        ...job,
        companyName: job.companyName || job.company?.name || job.postedBy.name,
        city: job.location,
        mode: job.workplaceType,
        salary: job.salaryRange,
        saved: job.bookmarks.length > 0,
        alreadyApplied: job.applications.length > 0,
        applicationsCount: job._count.applications,
        isVip: isVip(job.postedBy),
      })),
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

// Buscar vaga por ID
export const getJobById = async (req, res) => {
  try {
    const { id } = req.params;

    const job = await prisma.job.update({
      where: { id: parseInt(id) },
      data: { viewsCount: { increment: 1 } },
      include: {
        company: true,
        postedBy: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true,
            vipUntil: true,
          },
        },
      },
    });

    res.json({ success: true, data: job });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Atualizar vaga
export const updateJob = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const updateData = req.body;

    const existingJob = await prisma.job.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existingJob || existingJob.postedById !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    const allowed = ["title", "companyName", "description", "location", "jobType", "workplaceType", "salaryRange", "requirements", "benefits", "externalApplicationUrl", "expiresAt", "isActive"];
    const data = Object.fromEntries(Object.entries(updateData).filter(([key]) => allowed.includes(key)));
    const job = await prisma.job.update({
      where: { id: parseInt(id) },
      data,
      include: {
        company: true,
      },
    });

    res.json({ success: true, data: job });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Deletar vaga
export const deleteJob = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existingJob = await prisma.job.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existingJob || existingJob.postedById !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    await prisma.job.delete({
      where: { id: parseInt(id) },
    });

    res.json({ success: true, message: "Vaga deletada com sucesso" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Desativar vaga
export const deactivateJob = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const existingJob = await prisma.job.findUnique({
      where: { id: parseInt(id) },
    });

    if (!existingJob || existingJob.postedById !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    const job = await prisma.job.update({
      where: { id: parseInt(id) },
      data: { isActive: false },
    });

    res.json({ success: true, data: job });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Candidatar-se a uma vaga
export const applyToJob = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const { phone, resumeUrl, education } = req.body;

    // Verificar se a vaga existe e está ativa
    const job = await prisma.job.findUnique({
      where: { id: parseInt(id) },
    });

    if (!job || !job.isActive) {
      return res.status(404).json({
        success: false,
        error: "Vaga não encontrada ou não está mais ativa",
      });
    }

    // Verificar se já existe candidatura com este email para esta vaga
    if (job.postedById === userId) {
      return res.status(400).json({ success: false, error: "Você não pode se candidatar à sua própria vaga." });
    }

    const candidate = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, vipUntil: true },
    });
    if (!candidate) return res.status(401).json({ success: false, error: "Sessão inválida." });

    const existingApplication = await prisma.jobApplication.findFirst({
      where: {
        jobId: parseInt(id),
        OR: [{ candidateUserId: userId }, { email: candidate.email }],
      },
    });

    if (existingApplication) {
      return res.status(400).json({
        success: false,
        error: "Você já se candidatou para esta vaga",
      });
    }

    // Criar candidatura
    const application = await prisma.$transaction(async transaction => {
      const created = await transaction.jobApplication.create({
        data: {
          jobId: parseInt(id),
          candidateUserId: userId,
          name: candidate.name,
          email: candidate.email,
          phone: phone || candidate.phone || "",
          resumeUrl: resumeUrl || null,
          education: JSON.stringify(education || {}),
          isPriority: isVip(candidate),
        },
        include: {
          candidateUser: {
            select: { id: true, name: true, headline: true, avatar: true, vipUntil: true },
          },
        },
      });
      await transaction.job.update({
        where: { id: parseInt(id) },
        data: { applicantsCount: { increment: 1 } },
      });
      return created;
    });

    res.status(201).json({
      success: true,
      data: application,
      message: application.isPriority ? "Candidatura prioritária enviada!" : "Candidatura enviada com sucesso!",
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Listar candidaturas de uma vaga (apenas para quem postou a vaga)
export const getJobApplications = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const { page = 1, limit = 20, status } = req.query;
    const skip = (page - 1) * limit;

    // Verificar se o usuário é o dono da vaga
    const job = await prisma.job.findUnique({
      where: { id: parseInt(id) },
    });

    if (!job || job.postedById !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    const where = {
      jobId: parseInt(id),
      ...(status && { status }),
    };

    const applications = await prisma.jobApplication.findMany({
      where,
      skip: parseInt(skip),
      take: parseInt(limit),
      orderBy: [{ isPriority: "desc" }, { createdAt: "asc" }],
      include: {
        candidateUser: {
          select: { id: true, name: true, headline: true, avatar: true, vipUntil: true },
        },
      },
    });

    // Parse education JSON
    const applicationsWithParsedData = applications.map((app) => ({
      ...app,
      priority: app.isPriority,
      education: JSON.parse(app.education),
    }));

    const total = await prisma.jobApplication.count({ where });

    res.json({
      success: true,
      data: applicationsWithParsedData,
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

export const setJobSaved = async (req, res) => {
  const jobId = Number(req.params.id);
  if (!Number.isInteger(jobId) || jobId <= 0) {
    return res.status(400).json({ success: false, error: "ID de vaga inválido." });
  }
  try {
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } });
    if (!job) return res.status(404).json({ success: false, error: "Vaga não encontrada." });
    if (req.body.saved === false) {
      await prisma.jobBookmark.deleteMany({ where: { jobId, userId: req.userId } });
    } else {
      await prisma.jobBookmark.upsert({
        where: { jobId_userId: { jobId, userId: req.userId } },
        create: { jobId, userId: req.userId },
        update: {},
      });
    }
    res.json({ success: true, saved: req.body.saved !== false });
  } catch (error) {
    console.error("Erro ao salvar vaga:", error);
    res.status(500).json({ success: false, error: "Não foi possível salvar a vaga." });
  }
};

// Atualizar status de uma candidatura
export const updateApplicationStatus = async (req, res) => {
  try {
    const { jobId, applicationId } = req.params;
    const userId = req.userId;
    const { status, notes } = req.body;

    // Verificar se o usuário é o dono da vaga
    const job = await prisma.job.findUnique({
      where: { id: parseInt(jobId) },
    });

    if (!job || job.postedById !== userId) {
      return res.status(403).json({
        success: false,
        error: "Não autorizado",
      });
    }

    const application = await prisma.jobApplication.update({
      where: { id: parseInt(applicationId) },
      data: {
        status,
        notes: notes || undefined,
      },
    });

    res.json({
      success: true,
      data: application,
      message: "Status atualizado com sucesso",
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
