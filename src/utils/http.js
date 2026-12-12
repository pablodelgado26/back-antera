// Helpers compartilhados de validação/resposta.

export function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function parsePagination(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const rawLimit = Number.parseInt(query.limit, 10) || defaultLimit;
  const limit = Math.min(maxLimit, Math.max(1, rawLimit));
  return { page, limit, skip: (page - 1) * limit };
}

export function paginationMeta({ page, limit }, total) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

// Texto limpo com limite; retorna null se vier tipo errado.
export function cleanText(value, maxLength) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  return value.trim().slice(0, maxLength);
}

export function isHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Erro 500 sem vazar detalhes internos (SQL, caminhos, stack) pro cliente.
export function serverError(res, error, message = "Algo deu errado no servidor.") {
  console.error(message, error);
  return res.status(500).json({ success: false, error: message });
}

export function notFound(res, message = "Não encontrado.") {
  return res.status(404).json({ success: false, error: message });
}

export function badRequest(res, message) {
  return res.status(400).json({ success: false, error: message });
}
