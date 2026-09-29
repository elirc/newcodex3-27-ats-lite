import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createJob, getPublicJob, listPublicJobs, publishJob } from "./service.js";

const router = Router();

router.get("/public", asyncRoute(async (_req, res) => res.json({ jobs: await listPublicJobs() })));
router.get("/public/:slug", asyncRoute(async (req, res) => res.json({ job: await getPublicJob(req.params.slug) })));

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ title: z.string(), department: z.string(), location: z.string(), description: z.string() }).parse(req.body);
  res.status(201).json({ job: await createJob(req.user!, input) });
}));

router.post("/:jobId/publish", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  res.json({ job: await publishJob(req.user!, req.params.jobId) });
}));

export default router;
