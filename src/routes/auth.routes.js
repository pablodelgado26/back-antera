import express from 'express';
import AuthController from '../controllers/authController.js';

const authRouter = express.Router();

authRouter.get("/", AuthController.getAllUsers);
authRouter.post("/register", AuthController.register);
authRouter.post("/login", AuthController.login)
authRouter.post("/forgot-password", AuthController.requestPasswordReset);
authRouter.post("/reset-password", AuthController.resetPassword);

export default authRouter;