import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { uploadErrorHandler, uploadImage, uploadMiddleware } from "../controllers/uploadController.js";

const router = Router();

router.post(
  "/",
  authMiddleware,
  rateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: "Muitos uploads. Aguarde um pouco." }),
  (req, res, next) => uploadMiddleware(req, res, error => (error ? uploadErrorHandler(error, req, res, next) : next())),
  uploadImage,
);

export default router;
