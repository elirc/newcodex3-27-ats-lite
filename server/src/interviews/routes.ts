import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { scheduleInterview, submitFeedback } from "./service.js";

const router = Router();

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({
    applicationId: z.string(),
    interviewerId: z.string(),
    title: z.string(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    location: z.string().optional()
  }).parse(req.body);
  res.status(201).json({ interview: await scheduleInterview(req.user!, { ...input, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) }) });
}));

router.post("/:interviewId/feedback", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({
    score: z.number().int().min(1).max(5),
    recommendation: z.string(),
    rubric: z.record(z.unknown()),
    notes: z.string()
  }).parse(req.body);
  res.json({ feedback: await submitFeedback(req.user!, { interviewId: req.params.interviewId, ...input }) });
}));

export default router;
