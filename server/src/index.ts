import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import applicationRoutes from "./applications/routes.js";
import interviewRoutes from "./interviews/routes.js";
import jobRoutes from "./jobs/routes.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "recruiter-1", email: req.header("x-user-email") ?? "recruiter@example.com", roles: [req.header("x-interviewer") ? "member" : "admin"] };
  next();
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "ats-lite" }));
app.use("/api/jobs", jobRoutes);
app.use("/api/applications", applicationRoutes);
app.use("/api/interviews", interviewRoutes);
app.use(errorHandler);

app.listen(process.env.PORT ?? 4027, () => console.log("ATS API listening"));
