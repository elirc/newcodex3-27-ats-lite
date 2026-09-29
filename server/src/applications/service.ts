import { PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, type SessionUser } from "@learning/shared";
import { sendTemplateEmail } from "../email/templates.js";
import { enqueueVirusScan, mapScannerWebhook } from "../uploads/scan.js";

const prisma = new PrismaClient();

export async function submitApplication(input: {
  jobSlug: string;
  candidateName: string;
  candidateEmail: string;
  resume: { fileName: string; mimeType: string; sizeBytes: number; storageKey: string };
}) {
  const job = await prisma.jobPosting.findFirst({ where: { slug: input.jobSlug, status: "OPEN" } });
  if (!job) throw new NotFoundError("Open job");

  const application = await prisma.application.create({
    data: {
      jobId: job.id,
      candidateName: input.candidateName,
      candidateEmail: input.candidateEmail,
      resume: { create: input.resume }
    },
    include: { job: true, resume: true }
  });

  await enqueueVirusScan(input.resume.storageKey);
  await sendTemplateEmail("application_received", input.candidateEmail, { candidateName: input.candidateName, jobTitle: job.title });
  return application;
}

export async function moveApplication(actor: SessionUser, applicationId: string, stage: "APPLIED" | "SCREEN" | "INTERVIEW" | "OFFER" | "HIRED" | "REJECTED") {
  const application = await prisma.application.findUnique({ where: { id: applicationId }, include: { job: true } });
  if (!application) throw new NotFoundError("Application");
  if (application.job.recruiterId !== actor.id && !actor.roles.includes("admin")) throw new ConflictError("Only the recruiter or admin can move this application");
  return prisma.application.update({ where: { id: applicationId }, data: { stage } });
}

export async function updateResumeScan(storageKey: string, payload: { clean?: boolean; reason?: string }) {
  const result = mapScannerWebhook(payload);
  return prisma.resumeAsset.updateMany({
    where: { storageKey },
    data: { scanStatus: result.status, scanResult: result.result }
  });
}
