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
  APPLICANT_ENCRYPTION_KEY_HEX: z.string().length(64),
  APPLICANT_ENCRYPTION_KEY_ID: z.string().min(1),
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
  OCI_EMAIL_REGION: z.string().min(1),
  OCI_EMAIL_SMTP_HOST: z.string().min(1),
  OCI_EMAIL_SMTP_PORT: z.coerce.number().int().positive().default(587),
  OCI_EMAIL_SMTP_USERNAME: z.string().min(1),
  OCI_EMAIL_SMTP_PASSWORD: z.string().min(1),
  OCI_EMAIL_FROM: z.email(),
  OCI_EMAIL_ADMIN_RECIPIENT: z.email().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type EmailDeliveryEnv = ServerEnv & {
  OCI_EMAIL_ADMIN_RECIPIENT: string;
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
  if (!env.OCI_EMAIL_ADMIN_RECIPIENT) {
    throw new Error(
      "Invalid email delivery environment: OCI_EMAIL_ADMIN_RECIPIENT is required for the worker.",
    );
  }

  return env as EmailDeliveryEnv;
}
