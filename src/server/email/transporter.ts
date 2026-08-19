import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { getEmailDeliveryEnv } from "@/server/config/env";

let transporter: Transporter | null = null;

type GmailSmtpTransportOptions = Parameters<
  typeof nodemailer.createTransport
>[0] & {
  requireTLS?: boolean;
};

export function getEmailTransporter(): Transporter {
  if (transporter) {
    return transporter;
  }

  const env = getEmailDeliveryEnv();

  const transportOptions: GmailSmtpTransportOptions = {
    host: env.GMAIL_SMTP_HOST,
    port: env.GMAIL_SMTP_PORT,
    secure: false,
    requireTLS: true,
    auth: {
      user: env.GMAIL_SMTP_USERNAME,
      pass: env.GMAIL_SMTP_APP_PASSWORD,
    },
    pool: true,
    maxConnections: 3,
  };

  transporter = nodemailer.createTransport(transportOptions);

  return transporter;
}
