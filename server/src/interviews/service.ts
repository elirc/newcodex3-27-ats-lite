import { PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, type SessionUser } from "@learning/shared";
import { sendTemplateEmail } from "../email/templates.js";

const prisma = new PrismaClient();

export async function assertNoInterviewConflict(interviewerId: string, startsAt: Date, endsAt: Date, excludeInterviewId?: string) {
  const conflict = await prisma.interview.findFirst({
    where: {
      interviewerId,
      id: excludeInterviewId ? { not: excludeInterviewId } : undefined,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt }
    }
  });
  if (conflict) throw new ConflictError("Interviewer has a scheduling conflict", { conflictId: conflict.id });
}

export async function scheduleInterview(actor: SessionUser, input: { applicationId: string; interviewerId: string; title: string; startsAt: Date; endsAt: Date; location?: string }) {
  const application = await prisma.application.findUnique({ where: { id: input.applicationId }, include: { job: true } });
  if (!application) throw new NotFoundError("Application");
  if (application.job.recruiterId !== actor.id && !actor.roles.includes("admin")) throw new ConflictError("Only recruiter/admin can schedule interviews");
  if (input.endsAt <= input.startsAt) throw new ConflictError("Interview end time must be after start time");

  await assertNoInterviewConflict(input.interviewerId, input.startsAt, input.endsAt);
  const interview = await prisma.interview.create({ data: input, include: { interviewer: true, application: true } });
  await sendTemplateEmail("interview_scheduled", application.candidateEmail, { candidateName: application.candidateName, interviewTitle: input.title });
  return interview;
}

export async function submitFeedback(actor: SessionUser, input: { interviewId: string; score: number; recommendation: string; rubric: Record<string, unknown>; notes: string }) {
  const interview = await prisma.interview.findFirst({ where: { id: input.interviewId, interviewerId: actor.id } });
  if (!interview && !actor.roles.includes("admin")) throw new NotFoundError("Interview");
  return prisma.interviewFeedback.upsert({
    where: { interviewId: input.interviewId },
    create: { ...input, authorId: actor.id },
    update: { score: input.score, recommendation: input.recommendation, rubric: input.rubric, notes: input.notes, authorId: actor.id }
  });
}
