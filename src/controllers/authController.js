import prisma from "../lib/prisma.js";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import nodemailer from "nodemailer";
import { badRequest, cleanText, isHttpUrl, notFound, paginationMeta, parseId, parsePagination, serverError } from "../utils/http.js";

const passwordResetTtlMs = 60 * 60 * 1000;
const passwordResetCooldownMs = 60 * 1000;

function getMailConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;

  if (!host || !Number.isInteger(port) || port <= 0 || !user || !pass || !from) {
    return null;
  }

  return {
    from,
    resetUrl: process.env.PASSWORD_RESET_URL || "anterachat://reset-password",
    transport: nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === "true" || port === 465,
      auth: { user, pass },
    }),
  };
}

// Hash descartável para o login gastar o mesmo tempo quando o e-mail
// não existe (evita descobrir e-mails cadastrados pelo tempo de resposta).
const DUMMY_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

async function signToken(user) {
  return new SignJWT({ id: user.id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
}

function hashResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

class AuthController {
  //Registrar um novo usuário
  async register(req, res) {
    try {
      const { name, email, password, accountType = "Profissional" } = req.body;
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const normalizedName = String(name || "").trim();

      if (normalizedName.length < 2 || normalizedName.length > 80 || normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({
          success: false,
          error: "Informe um nome e um e-mail válidos.",
        });
      }
      if (typeof password !== "string" || password.length < 6 || password.length > 72) {
        return res.status(400).json({
          success: false,
          error: "A senha precisa ter entre 6 e 72 caracteres.",
        });
      }
      if (!["Profissional", "Empresa/vendedor"].includes(accountType)) {
        return res.status(400).json({
          success: false,
          error: "Escolha Profissional ou Empresa/vendedor como tipo de conta.",
        });
      }

      const userExists = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (userExists) {
        return res.status(409).json({
          success: false,
          error: "Este e-mail já está em uso.",
        });
      }

      const hashedPassword = await bcrypt.hash(password, 12);

      const user = await prisma.user.create({
        data: {
          name: normalizedName,
          email: normalizedEmail,
          password: hashedPassword,
          accountType,
        },
        select: {
          id: true,
          name: true,
          email: true,
          headline: true,
          avatar: true,
          bio: true,
          accountType: true,
          vipUntil: true,
          createdAt: true,
        },
      });

      const token = await signToken(user);

      return res.status(201).json({
        success: true,
        message: "Usuário criado com sucesso!",
        data: {
          token,
          user,
        },
      });
    } catch (error) {
      if (error.code === "P2002") {
        return res.status(409).json({ success: false, error: "Este e-mail já está em uso." });
      }
      console.error("Erro ao criar novo usuário:", error);
      res.status(500).json({ success: false, error: "Erro ao criar novo usuário." });
    }
  }

  async login(req, res) {
    try {
      const { email, password } = req.body;
      const normalizedEmail = String(email || "").trim().toLowerCase();

      if (!normalizedEmail || typeof password !== "string" || !password) {
        return res
          .status(400)
          .json({ success: false, error: "E-mail e senha são obrigatórios." });
      }

      const user = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });

      const isPasswordValid = await bcrypt.compare(
        password.slice(0, 72),
        user?.password || DUMMY_HASH,
      );
      if (!user) {
        return res.status(401).json({ success: false, error: "E-mail ou senha incorretos." });
      }
      if (!isPasswordValid) {
        return res.status(401).json({ success: false, error: "E-mail ou senha incorretos." });
      }

      const token = await signToken(user);

      // Remover senha do retorno
      const { password: _, ...userWithoutPassword } = user;

      return res.json({
        success: true,
        message: "Login realizado com sucesso!",
        data: {
          token,
          user: userWithoutPassword,
        },
      });
    } catch (error) {
      console.error("Erro ao fazer login:", error);
      res.status(500).json({ success: false, error: "Erro ao fazer login." });
    }
  }

  async requestPasswordReset(req, res) {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: "Informe um e-mail válido." });
    }

    const mailConfig = getMailConfig();
    if (!mailConfig) {
      return res.status(503).json({
        success: false,
        error: "A recuperação de senha ainda não está configurada no servidor.",
      });
    }

    try {
      const user = await prisma.user.findUnique({ where: { email } });
      if (user) {
        const now = new Date();
        const recentToken = await prisma.passwordResetToken.findFirst({
          where: {
            userId: user.id,
            usedAt: null,
            createdAt: { gt: new Date(now.getTime() - passwordResetCooldownMs) },
          },
        });

        if (!recentToken) {
          const token = randomBytes(32).toString("hex");
          const tokenHash = hashResetToken(token);
          await prisma.$transaction([
            prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
            prisma.passwordResetToken.create({
              data: {
                userId: user.id,
                tokenHash,
                expiresAt: new Date(now.getTime() + passwordResetTtlMs),
              },
            }),
          ]);

          const separator = mailConfig.resetUrl.includes("?") ? "&" : "?";
          const resetLink = `${mailConfig.resetUrl}${separator}token=${encodeURIComponent(token)}`;
          try {
            await mailConfig.transport.sendMail({
              from: mailConfig.from,
              to: user.email,
              subject: "Redefinição de senha da Antera Chat",
              text: `Use este link para redefinir sua senha. Ele expira em uma hora:\n\n${resetLink}\n\nSe você não solicitou a redefinição, ignore este e-mail.`,
            });
          } catch (error) {
            await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
            console.error("Erro ao enviar e-mail de redefinição de senha:", error);
            return res.status(503).json({
              success: false,
              error: "Não foi possível enviar o e-mail de redefinição. Tente novamente mais tarde.",
            });
          }
        }
      }

      return res.json({
        success: true,
        message: "Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.",
      });
    } catch (error) {
      console.error("Erro ao solicitar redefinição de senha:", error);
      return res.status(500).json({
        success: false,
        error: "Não foi possível solicitar a redefinição de senha.",
      });
    }
  }

  async resetPassword(req, res) {
    const { token, password } = req.body;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({ success: false, error: "Link de redefinição inválido ou expirado." });
    }
    if (typeof password !== "string" || password.length < 6 || password.length > 72) {
      return res.status(400).json({
        success: false,
        error: "A nova senha precisa ter entre 6 e 72 caracteres.",
      });
    }

    try {
      const now = new Date();
      const reset = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: hashResetToken(token) },
      });
      if (!reset || reset.usedAt || reset.expiresAt <= now) {
        return res.status(400).json({ success: false, error: "Link de redefinição inválido ou expirado." });
      }

      const hashedPassword = await bcrypt.hash(password, 12);
      await prisma.$transaction(async transaction => {
        const claimed = await transaction.passwordResetToken.updateMany({
          where: {
            id: reset.id,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) {
          throw Object.assign(new Error("Link de redefinição inválido ou expirado."), { status: 400 });
        }
        await transaction.user.update({
          where: { id: reset.userId },
          data: { password: hashedPassword },
        });
        await transaction.passwordResetToken.deleteMany({
          where: { userId: reset.userId, id: { not: reset.id } },
        });
      });

      return res.json({ success: true, message: "Senha redefinida com sucesso." });
    } catch (error) {
      if (error.status === 400) {
        return res.status(400).json({ success: false, error: error.message });
      }
      console.error("Erro ao redefinir senha:", error);
      return res.status(500).json({ success: false, error: "Não foi possível redefinir a senha." });
    }
  }
}

export default new AuthController();
