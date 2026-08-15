import { z } from "zod";
import { DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET } from "@/lib/recaptcha/test-override";

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  AUTH_TRUST_HOST: z.string().optional(),
  OVK_BASE_URL: z.url(),
  APPLICANT_LOOKUP_HMAC_KEY: z.string().min(32),
  APPLICANT_LOOKUP_HASH_VERSION: z.coerce.number().int().positive().default(2),
  APPLICANT_ENCRYPTION_KEY_ID: z.string().min(1),
  APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL: z.string().min(1),
  RECAPTCHA_SITE_KEY: z.string().min(1),
  RECAPTCHA_PROJECT_ID: z.string().min(1).optional(),
  RECAPTCHA_API_KEY: z.string().min(1),
  RECAPTCHA_EXPECTED_ACTION: z
    .string()
    .min(1)
    .default("public_registration_submit"),
  RECAPTCHA_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
  RECAPTCHA_TEST_OVERRIDE_ENABLED: z.coerce
    .boolean()
    .default(process.env.NODE_ENV !== "production"),
  RECAPTCHA_TEST_OVERRIDE_SECRET: z
    .string()
    .min(1)
    .default(DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET),
  MAPY_API_KEY: z.string().min(1),
  GMAIL_SMTP_HOST: z.literal("smtp.gmail.com").optional(),
  GMAIL_SMTP_PORT: z.coerce.number().int().refine((value) => value === 587, {
    message: "GMAIL_SMTP_PORT must be 587.",
  }).optional(),
  GMAIL_SMTP_USERNAME: z.literal("sender@example.com").optional(),
  GMAIL_SMTP_APP_PASSWORD: z.string().length(16).optional(),
  GMAIL_EMAIL_FROM: z.literal("sender@example.com").optional(),
  GMAIL_EMAIL_ADMIN_RECIPIENT: z.email().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type EmailDeliveryEnv = ServerEnv & {
  GMAIL_SMTP_HOST: "smtp.gmail.com";
  GMAIL_SMTP_PORT: 587;
  GMAIL_SMTP_USERNAME: "sender@example.com";
  GMAIL_SMTP_APP_PASSWORD: string;
  GMAIL_EMAIL_FROM: "sender@example.com";
  GMAIL_EMAIL_ADMIN_RECIPIENT: string;
};

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(
  overrides?: Partial<NodeJS.ProcessEnv>,
): ServerEnv {
  if (!overrides && cachedEnv) {
    return cachedEnv;
  }

  const parsed = serverEnvSchema.safeParse({
    ...process.env,
    ...overrides,
  });

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid server environment: ${formatted}`);
  }

  if (!overrides) {
    cachedEnv = parsed.data;
  }

  return parsed.data;
}

export function getEmailDeliveryEnv(
  env: ServerEnv = getServerEnv(),
): EmailDeliveryEnv {
  if (
    !env.GMAIL_SMTP_HOST ||
    !env.GMAIL_SMTP_PORT ||
    !env.GMAIL_SMTP_USERNAME ||
    !env.GMAIL_SMTP_APP_PASSWORD ||
    !env.GMAIL_EMAIL_FROM ||
    !env.GMAIL_EMAIL_ADMIN_RECIPIENT
  ) {
    throw new Error(
      "Invalid email delivery environment: GMAIL_EMAIL_ADMIN_RECIPIENT is required for the worker.",
    );
  }

  if (
    env.GMAIL_EMAIL_ADMIN_RECIPIENT.toLowerCase() === env.GMAIL_EMAIL_FROM.toLowerCase()
    || env.GMAIL_EMAIL_ADMIN_RECIPIENT.toLowerCase() === env.GMAIL_SMTP_USERNAME.toLowerCase()
  ) {
    throw new Error(
      "Invalid email delivery environment: GMAIL_EMAIL_ADMIN_RECIPIENT must differ from the Gmail sender.",
    );
  }

  return env as EmailDeliveryEnv;
}
