import prisma from "../lib/prisma.js";
import { notifyEveryone } from "./notificationController.js";
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";


const isVip = user =>
  !!user?.vipUntil && new Date(user.vipUntil).getTime() > Date.now();

// requirements/benefits são JSON string no banco; aceita array ou texto.
function normalizeListField(value) {
  if (value === undefined || value === null || value === "") return null;
  if (Array.isArray(value)) {
    return JSON.stringify(value.map(item => String(item).trim()).filter(Boolean).slice(0, 30));
  }
  if (typeof value === "string") return value.slice(0, 2000);
  return undefined;
}

function parseListField(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [value];
  } catch {
    return [value];
  }
}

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
    const normalizedRequirements = normalizeListField(requirements);
    const normalizedBenefits = normalizeListField(benefits);
    if (normalizedRequirements === undefined || normalizedBenefits === undefined) {
      return badRequest(res, "Requisitos/benefícios devem ser texto ou lista de textos.");
    }
    if (externalApplicationUrl && !isHttpUrl(externalApplicationUrl)) {
      return badRequest(res, "Link externo de candidatura inválido.");
    }
    const parsedExpiresAt = expiresAt ? new Date(expiresAt) : null;
    if (parsedExpiresAt && Number.isNaN(parsedExpiresAt.getTime())) {
      return badRequest(res, "Data de expiração inválida.");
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
          title: String(title).trim().slice(0, 120),
          companyName: String(companyName).trim().slice(0, 120),
          description: String(description).trim().slice(0, 3000),
          location: String(city || location).trim().slice(0, 120),
          jobType: cleanText(jobType, 40) || "CLT",
          workplaceType: cleanText(mode || workplaceType, 40) || "Presencial",
          salaryRange: cleanText(salary || salaryRange, 80),
          requirements: normalizedRequirements,
          benefits: normalizedBenefits,
          externalApplicationUrl: externalApplicationUrl || null,
          companyId: null,
          postedById: userId,
          expiresAt: parsedExpiresAt,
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

    await notifyEveryone({
      senderId: req.userId,
      type: "job",
      jobId: job.id,
      body: `${job.title} · ${job.location}`,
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
    serverError(res, error);
  }
};

// Listar vagas
export const getAllJobs = async (req, res) => {
  try {
    const { jobType, workplaceType, location, search, saved } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    const where = {
      isActive: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      ...(jobType && { jobType }),
      ...(workplaceType && { workplaceType }),
      ...(location && {
        location: { contains: location },
      }),
      ...(search && {
        AND: [{
          OR: [
            { title: { contains: String(search).slice(0, 100) } },
            { description: { contains: String(search).slice(0, 100) } },
            { companyName: { contains: String(search).slice(0, 100) } },
            { location: { contains: String(search).slice(0, 100) } },
            { postedBy: { is: { name: { contains: String(search).slice(0, 100) } } } },
          ],
        }],
      }),
      ...(saved === "true" && {
        bookmarks: { some: { userId: req.userId } },
      }),
    };

    const jobs = await prisma.job.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ featuredUntil: "desc" }, { createdAt: "desc" }],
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
        requirementsList: parseListField(job.requirements),
        benefitsList: parseListField(job.benefits),
        isVip: isVip(job.postedBy),
      })),
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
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

    res.json({
      success: true,
      data: {
        ...job,
        city: job.location,
        mode: job.workplaceType,
        salary: job.salaryRange,
        requirementsList: parseListField(job.requirements),
        benefitsList: parseListField(job.benefits),
        isVip: isVip(job.postedBy),
      },
    });
  } catch (error) {
    if (error.code === "P2025") return notFound(res, "Vaga não encontrada.");
    serverError(res, error);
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
    for (const field of ["requirements", "benefits"]) {
      if (field in data) {
        data[field] = normalizeListField(data[field]);
        if (data[field] === undefined) return badRequest(res, "Requisitos/benefícios devem ser texto ou lista de textos.");
      }
    }
    if (data.externalApplicationUrl && !isHttpUrl(data.externalApplicationUrl)) {
      return badRequest(res, "Link externo de candidatura inválido.");
    }
    if ("expiresAt" in data) {
      data.expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
      if (data.expiresAt && Number.isNaN(data.expiresAt.getTime())) {
        return badRequest(res, "Data de expiração inválida.");
      }
    }
    if ("isActive" in data) data.isActive = !!data.isActive;
    const job = await prisma.job.update({
      where: { id: parseInt(id) },
      data,
      include: {
        company: true,
      },
    });

    res.json({ success: true, data: job });
  } catch (error) {
    serverError(res, error);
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
    serverError(res, error);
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
    serverError(res, error);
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

    if (!job || !job.isActive || (job.expiresAt && job.expiresAt <= new Date())) {
      return res.status(404).json({
        success: false,
        error: "Vaga não encontrada ou não está mais ativa",
      });
    }
    if (resumeUrl && !isHttpUrl(resumeUrl)) {
      return badRequest(res, "Link do currículo inválido.");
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
    serverError(res, error);
  }
};

// Listar candidaturas de uma vaga (apenas para quem postou a vaga)
export const getJobApplications = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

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
      skip,
      take: limit,
      orderBy: [{ isPriority: "desc" }, { createdAt: "asc" }],
      include: {
        candidateUser: {
          select: { id: true, name: true, headline: true, avatar: true, vipUntil: true },
        },
      },
    });

    // Parse education JSON
    const applicationsWithParsedData = applications.map((app) => {
      let education = {};
      try {
        education = JSON.parse(app.education || "{}");
      } catch {
        education = { raw: app.education };
      }
      return { ...app, priority: app.isPriority, education };
    });

    const total = await prisma.jobApplication.count({ where });

    res.json({
      success: true,
      data: applicationsWithParsedData,
      pagination: paginationMeta({ page, limit }, total),
    });
  } catch (error) {
    serverError(res, error);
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

    const allowedStatuses = ["pending", "reviewing", "accepted", "rejected"];
    if (status !== undefined && !allowedStatuses.includes(status)) {
      return badRequest(res, "Status de candidatura inválido.");
    }
    // A candidatura precisa pertencer a ESTA vaga (antes dava para
    // alterar candidatura de vaga de outra pessoa pelo ID).
    const existingApplication = await prisma.jobApplication.findUnique({
      where: { id: parseInt(applicationId) },
      select: { id: true, jobId: true },
    });
    if (!existingApplication || existingApplication.jobId !== parseInt(jobId)) {
      return notFound(res, "Candidatura não encontrada nesta vaga.");
    }
    const application = await prisma.jobApplication.update({
      where: { id: existingApplication.id },
      data: {
        status: status || undefined,
        notes: cleanText(notes, 1000) ?? undefined,
      },
    });

    res.json({
      success: true,
      data: application,
      message: "Status atualizado com sucesso",
    });
  } catch (error) {
    serverError(res, error);
  }
};
