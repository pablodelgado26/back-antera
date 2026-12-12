import express from "express";
import { config } from "dotenv";
import cors from "cors";

import router from "./routes/index.routes.js";
import prisma from "./lib/prisma.js";
import { uploadsDir } from "./controllers/uploadController.js";

config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error("JWT_SECRET ausente ou muito curto no .env. Defina um segredo com pelo menos 16 caracteres.");
  process.exit(1);
}

const port = Number(process.env.PORT) || 4000;
const app = express();

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);

// Cabeçalhos de segurança básicos (equivalente enxuto do helmet).
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
  });
  next();
});

// CORS: por padrão libera qualquer origem (app mobile não usa CORS,
// isso importa para clientes web). Em produção, defina
// CORS_ORIGINS=https://seusite.com,https://app.seusite.com no .env.
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: allowedOrigins.length ? allowedOrigins : "*",
    credentials: allowedOrigins.length > 0,
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Fotos enviadas pelos usuários (nomes aleatórios, sem listagem).
app.use("/uploads", express.static(uploadsDir, { index: false, maxAge: "30d", immutable: true }));

app.use("/api", router);

app.use((req, res) => {
  res.status(404).json({ success: false, error: "Rota não encontrada" });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: "Conteúdo enviado é grande demais." });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ success: false, error: "JSON inválido no corpo da requisição." });
  }
  console.error(err.stack);
  return res.status(500).json({
    success: false,
    error: "Algo deu errado!",
    message: process.env.NODE_ENV === "development" ? err.message : undefined,
  });
});

const server = app.listen(port, () => {
  console.log(`🚀 Reserva Chat API rodando na porta ${port}`);
  console.log(`📍 http://localhost:${port}/api`);
  console.log(`🌱 Ambiente: ${process.env.NODE_ENV || "development"}`);
});

// Encerramento limpo: fecha HTTP e conexão com o banco.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
