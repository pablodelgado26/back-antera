import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { cancelVip, getVipStatus, subscribeVip } from "../controllers/vipController.js";

const router = Router();

router.get("/", authMiddleware, getVipStatus);
router.post("/subscribe", authMiddleware, subscribeVip);
router.post("/cancel", authMiddleware, cancelVip);

export default router;
