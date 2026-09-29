import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.interviewFeedback.deleteMany();
  await prisma.interview.deleteMany();
  await prisma.resumeAsset.deleteMany();
  await prisma.application.deleteMany();
  await prisma.emailTemplate.deleteMany();
  await prisma.jobPosting.deleteMany();
  await prisma.user.deleteMany();

  const recruiter = await prisma.user.create({ data: { id: "recruiter-1", email: "recruiter@example.com", name: "Riley Recruiter", roles: ["RECRUITER", "ADMIN"] } });
  await prisma.user.create({ data: { id: "interviewer-1", email: "interviewer@example.com", name: "Ivy Interviewer", roles: ["INTERVIEWER"] } });
  await prisma.emailTemplate.createMany({
    data: [
      { key: "application_received", subject: "Application received for {{jobTitle}}", html: "<p>Thanks {{candidateName}}, we received your application.</p>" },
      { key: "interview_scheduled", subject: "Interview scheduled: {{interviewTitle}}", html: "<p>{{candidateName}}, your interview has been scheduled.</p>" }
    ]
  });
  await prisma.jobPosting.create({
    data: {
      recruiterId: recruiter.id,
      slug: "senior-frontend-engineer",
      title: "Senior Frontend Engineer",
      department: "Engineering",
      location: "Remote",
      description: "Build thoughtful product experiences with React and TypeScript.",
      status: "OPEN"
    }
  });
}

main().finally(async () => prisma.$disconnect());
