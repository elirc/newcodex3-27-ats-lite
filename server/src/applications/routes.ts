import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { moveApplication, submitApplication, updateResumeScan } from "./service.js";

const router = Router();

router.post("/public", asyncRoute(async (req, res) => {
  const input = z.object({
    jobSlug: z.string(),
    candidateName: z.string(),
    candidateEmail: z.string().email(),
    resume: z.object({ fileName: z.string(), mimeType: z.string(), sizeBytes: z.number().int().positive(), storageKey: z.string() })
  }).parse(req.body);
  res.status(201).json({ application: await submitApplication(input) });
}));

router.post("/:applicationId/stage", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const stage = z.enum(["APPLIED", "SCREEN", "INTERVIEW", "OFFER", "HIRED", "REJECTED"]).parse(req.body.stage);
  res.json({ application: await moveApplication(req.user!, req.params.applicationId, stage) });
}));

router.post("/resume-scans", asyncRoute(async (req, res) => {
  const input = z.object({ storageKey: z.string(), clean: z.boolean().optional(), reason: z.string().optional() }).parse(req.body);
  res.json(await updateResumeScan(input.storageKey, input));
}));

export default router;
