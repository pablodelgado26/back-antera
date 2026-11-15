import { jwtVerify } from "jose";

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  //Verificar se o token exite
  if (!authHeader) {
    return res.status(401).json({
      error: "Token não fornecido!",
    });
  }
  // Retirar o token do Bearer
  const parts = authHeader.split(" ");

  if (parts.length !== 2) {
    return res.status(401).json({ error: "Token mal formatado" });
  }

  const [schema, token] = parts;

  // Verificar se o schema é Bearer
  if (!/^Bearer$/i.test(schema)) {
    return res.status(401).json({ error: "Token mal formatado" });
  }

  //Verificar  se o  token é válido
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ success: false, error: "Autenticação indisponível no servidor." });
  }

  try {
    const { payload: decoded } = await jwtVerify(
      token,
      new TextEncoder().encode(process.env.JWT_SECRET),
      { algorithms: ["HS256"] },
    );
    if (!Number.isInteger(Number(decoded.id))) {
      return res.status(401).json({ success: false, error: "Token inválido." });
    }
    const userId = Number(decoded.id);
    req.userId = userId;
    req.user = { id: userId, userId };
    return next();
  } catch {
    return res.status(401).json({ success: false, error: "Token inválido ou expirado." });
  }
};

export default authMiddleware;
