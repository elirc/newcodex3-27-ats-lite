import { PrismaClient } from "@prisma/client";
import { Resend } from "resend";

const prisma = new PrismaClient();
const resend = new Resend(process.env.RESEND_API_KEY ?? "re_learning");

function render(template: string, data: Record<string, string>) {
  return Object.entries(data).reduce((text, [key, value]) => text.replaceAll(`{{${key}}}`, value), template);
}

export async function sendTemplateEmail(key: string, to: string, data: Record<string, string>) {
  const template = await prisma.emailTemplate.findUnique({ where: { key } });
  if (!template) throw new Error(`Email template not found: ${key}`);
  return resend.emails.send({
    from: process.env.EMAIL_FROM ?? "recruiting@example.com",
    to,
    subject: render(template.subject, data),
    html: render(template.html, data)
  });
}
