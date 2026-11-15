import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import {
  createJob,
  getAllJobs,
  getJobById,
  updateJob,
  deleteJob,
  deactivateJob,
  applyToJob,
  getJobApplications,
  updateApplicationStatus,
  setJobSaved,
} from "../controllers/jobController.js";

const router = Router();

// Rotas de vagas
router.post("/", authMiddleware, createJob);
router.get("/", authMiddleware, getAllJobs);
router.get("/:id", authMiddleware, getJobById);
router.put("/:id", authMiddleware, updateJob);
router.delete("/:id", authMiddleware, deleteJob);
router.patch("/:id/deactivate", authMiddleware, deactivateJob);
router.put("/:id/save", authMiddleware, setJobSaved);

// Rotas de candidaturas
router.post("/:id/apply", authMiddleware, applyToJob);
router.get("/:id/applications", authMiddleware, getJobApplications);
router.patch(
  "/:jobId/applications/:applicationId",
  authMiddleware,
  updateApplicationStatus,
);

export default router;
