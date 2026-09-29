import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";

const prisma = new PrismaClient();

function slugify(title: string) {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}-${Date.now().toString(36)}`;
}

export async function createJob(actor: SessionUser, input: { title: string; department: string; location: string; description: string }) {
  return prisma.jobPosting.create({
    data: {
      recruiterId: actor.id,
      slug: slugify(input.title),
      ...input
    }
  });
}

export async function publishJob(actor: SessionUser, jobId: string) {
  const job = await prisma.jobPosting.findFirst({ where: { id: jobId, recruiterId: actor.id } });
  if (!job) throw new NotFoundError("Job");
  return prisma.jobPosting.update({ where: { id: job.id }, data: { status: "OPEN" } });
}

export async function listPublicJobs() {
  return prisma.jobPosting.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "desc" } });
}

export async function getPublicJob(slug: string) {
  const job = await prisma.jobPosting.findFirst({ where: { slug, status: "OPEN" } });
  if (!job) throw new NotFoundError("Open job");
  return job;
}
