import prisma from '../lib/prisma.js';
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";


// Criar empresa
export const createCompany = async (req, res) => {
  try {
    const data = {
      name: cleanText(req.body.name, 120),
      description: cleanText(req.body.description, 1000),
      logo: req.body.logo || null,
      website: req.body.website || null,
      industry: cleanText(req.body.industry, 80),
      size: cleanText(req.body.size, 40),
      location: cleanText(req.body.location, 120),
    };
    if (!data.name) return badRequest(res, "Informe o nome da empresa.");
    if ((data.logo && !isHttpUrl(data.logo)) || (data.website && !isHttpUrl(data.website))) {
      return badRequest(res, "Logo/site precisam ser URLs http(s) válidas.");
    }
    const company = await prisma.company.create({ data });

    res.status(201).json({ success: true, data: company });
  } catch (error) {
    serverError(res, error);
  }
};

// Listar empresas
export const getAllCompanies = async (req, res) => {
  try {
    const search = cleanText(req.query.search, 100);
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    // Sem mode:"insensitive": o SQLite não suporta no Prisma.
    const where = search
      ? {
          OR: [
            { name: { contains: search } },
            { description: { contains: search } }
          ]
        }
      : {};

    const companies = await prisma.company.findMany({
      where,
      skip,
      take: limit,
      include: {
        _count: {
          select: {
            employees: true,
            jobs: true
          }
        }
      }
    });

    const total = await prisma.company.count({ where });

    res.json({
      success: true,
      data: companies,
      pagination: paginationMeta({ page, limit }, total)
    });
  } catch (error) {
    serverError(res, error);
  }
};

// Buscar empresa por ID
export const getCompanyById = async (req, res) => {
  try {
    const { id } = req.params;

    const company = await prisma.company.findUnique({
      where: { id: parseInt(id) },
      include: {
        employees: {
          select: {
            id: true,
            name: true,
            avatar: true,
            headline: true
          },
          take: 10
        },
        jobs: {
          where: { isActive: true },
          take: 5,
          orderBy: { createdAt: 'desc' }
        },
        _count: {
          select: {
            employees: true,
            jobs: true
          }
        }
      }
    });

    if (!company) {
      return res.status(404).json({
        success: false,
        error: 'Empresa não encontrada'
      });
    }

    res.json({ success: true, data: company });
  } catch (error) {
    serverError(res, error);
  }
};

// Atualizar empresa
export const updateCompany = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return badRequest(res, "ID de empresa inválido.");
    const me = await prisma.user.findUnique({ where: { id: req.userId }, select: { companyId: true } });
    if (!me || me.companyId !== id) {
      return res.status(403).json({ success: false, error: "Só quem faz parte da empresa pode editá-la." });
    }
    const data = {};
    for (const [field, max] of Object.entries({ name: 120, description: 1000, industry: 80, size: 40, location: 120 })) {
      if (req.body[field] !== undefined) data[field] = cleanText(req.body[field], max);
    }
    for (const field of ["logo", "website"]) {
      if (req.body[field] !== undefined) {
        if (req.body[field] && !isHttpUrl(req.body[field])) {
          return badRequest(res, "Logo/site precisam ser URLs http(s) válidas.");
        }
        data[field] = req.body[field] || null;
      }
    }
    const company = await prisma.company.update({ where: { id }, data });

    res.json({ success: true, data: company });
  } catch (error) {
    serverError(res, error);
  }
};

// Deletar empresa
export const deleteCompany = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return badRequest(res, "ID de empresa inválido.");
    const me = await prisma.user.findUnique({ where: { id: req.userId }, select: { companyId: true } });
    if (!me || me.companyId !== id) {
      return res.status(403).json({ success: false, error: "Só quem faz parte da empresa pode excluí-la." });
    }
    await prisma.company.delete({ where: { id } });

    res.json({ success: true, message: 'Empresa deletada com sucesso' });
  } catch (error) {
    serverError(res, error);
  }
};
