import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { createStory, deleteStory, listStories, storyViewers, toggleStoryLike, viewStory } from "../controllers/storyController.js";

const router = Router();

router.get("/", authMiddleware, listStories);
router.post("/", authMiddleware, createStory);
router.delete("/:id", authMiddleware, deleteStory);
router.post("/:id/view", authMiddleware, viewStory);
router.post("/:id/like", authMiddleware, toggleStoryLike);
router.get("/:id/viewers", authMiddleware, storyViewers);

export default router;
