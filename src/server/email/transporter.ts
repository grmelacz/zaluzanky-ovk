import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { getServerEnv } from "@/server/config/env";

let transporter: Transporter | null = null;

export function getEmailTransporter(): Transporter {
  if (transporter) {
    return transporter;
  }

  const env = getServerEnv();

  transporter = nodemailer.createTransport({
    host: env.OCI_EMAIL_SMTP_HOST,
    port: env.OCI_EMAIL_SMTP_PORT,
    secure: env.OCI_EMAIL_SMTP_PORT === 465,
    auth: {
      user: env.OCI_EMAIL_SMTP_USERNAME,
      pass: env.OCI_EMAIL_SMTP_PASSWORD,
    },
    pool: true,
    maxConnections: 3,
  });

  return transporter;
}
