import express from "express";
import AuthController from "../controllers/authController.js";
import { rateLimit } from "../middleware/rateLimit.js";

const authRouter = express.Router();

// A antiga rota GET /auth listava todos os usuários (com e-mail) sem
// login. Foi removida: busca de pessoas é /api/profile/search, logado.
authRouter.post("/register", rateLimit({ max: 20 }), AuthController.register);
authRouter.post("/login", rateLimit({ max: 30 }), AuthController.login);
authRouter.post("/forgot-password", rateLimit({ max: 10 }), AuthController.requestPasswordReset);
authRouter.post("/reset-password", rateLimit({ max: 20 }), AuthController.resetPassword);

export default authRouter;
