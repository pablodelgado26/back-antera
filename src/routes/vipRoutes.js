import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { activateCompanyPlan, cancelVip, getVipStatus, subscribeVip } from "../controllers/vipController.js";
import { createPixCheckout, getPaymentStatus, mercadoPagoWebhook } from "../controllers/paymentController.js";

const router = Router();

router.get("/", authMiddleware, getVipStatus);
router.post("/subscribe", authMiddleware, subscribeVip);
router.post("/cancel", authMiddleware, cancelVip);
router.post("/company-plan", authMiddleware, activateCompanyPlan);
router.post("/checkout", authMiddleware, createPixCheckout);
router.get("/payment/:paymentId", authMiddleware, getPaymentStatus);
router.post("/webhook", mercadoPagoWebhook);

export default router;
