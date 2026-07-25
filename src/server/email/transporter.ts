import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { getServerEnv } from "@/server/config/env";

let transporter: Transporter | null = null;

type OciEmailTransportOptions = Parameters<typeof nodemailer.createTransport>[0] & {
  requireTLS?: boolean;
};

export function getEmailTransporter(): Transporter {
  if (transporter) {
    return transporter;
  }

  const env = getServerEnv();

  const transportOptions: OciEmailTransportOptions = {
    host: env.OCI_EMAIL_SMTP_HOST,
    port: env.OCI_EMAIL_SMTP_PORT,
    secure: env.OCI_EMAIL_SMTP_PORT === 465,
    requireTLS: env.OCI_EMAIL_SMTP_PORT === 587,
    auth: {
      user: env.OCI_EMAIL_SMTP_USERNAME,
      pass: env.OCI_EMAIL_SMTP_PASSWORD,
    },
    pool: true,
    maxConnections: 3,
  };

  transporter = nodemailer.createTransport(transportOptions);

  return transporter;
}
