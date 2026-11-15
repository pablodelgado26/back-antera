import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import {
  createProduct,
  deleteProduct,
  getProduct,
  getProducts,
  reserveProduct,
  updateProduct,
} from "../controllers/productController.js";

const router = Router();

router.get("/", authMiddleware, getProducts);
router.get("/:id", authMiddleware, getProduct);
router.post("/", authMiddleware, createProduct);
router.post("/:id/reserve", authMiddleware, reserveProduct);
router.put("/:id", authMiddleware, updateProduct);
router.delete("/:id", authMiddleware, deleteProduct);

export default router;
