// Rate limit simples em memória, suficiente para uma instância.
// Protege login/cadastro/recuperação de senha contra força bruta.
const buckets = new Map();

export function rateLimit({ windowMs = 15 * 60 * 1000, max = 30, message } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip || req.socket?.remoteAddress || "unknown"}:${req.path}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        error: message || "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
      });
    }
    bucket.count += 1;
    return next();
  };
}

// Limpeza periódica para o mapa não crescer sem limite.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, 10 * 60 * 1000).unref?.();
