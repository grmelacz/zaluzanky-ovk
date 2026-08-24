import { z } from "zod";
import { resolveSecretFileEnvironment } from "@/server/config/secret-files";

const ISO_8601_INSTANT_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/u;

export function parseRegistrationDeadline(value: string): Date {
  const trimmed = value.trim();
  const match = ISO_8601_INSTANT_WITH_OFFSET.exec(trimmed);
  if (!match) {
    throw new Error(
      "REGISTRATION_DEADLINE must be an ISO 8601 instant with an explicit UTC offset.",
    );
  }

  const [
    ,
    yearText,
    monthText,
    dayText,
    hourText,
    minuteText,
    secondText,
    fractionText,
    offset = "",
  ] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const milliseconds = Number((fractionText ?? "").padEnd(3, "0") || "0");
  const offsetHours = offset === "Z" ? 0 : Number(offset.slice(1, 3));
  const offsetMinutes = offset === "Z" ? 0 : Number(offset.slice(4, 6));

  const localUtc = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second, milliseconds),
  );
  const hasValidDateParts =
    localUtc.getUTCFullYear() === year &&
    localUtc.getUTCMonth() === month - 1 &&
    localUtc.getUTCDate() === day &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHours <= 23 &&
    offsetMinutes <= 59;
  if (!hasValidDateParts) {
    throw new Error("REGISTRATION_DEADLINE must be a valid ISO 8601 instant.");
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("REGISTRATION_DEADLINE must be a valid ISO 8601 instant.");
  }
  return parsed;
}

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  AUTH_TRUST_HOST: z.string().optional(),
  OVK_BASE_URL: z.url(),
  REGISTRATION_DEADLINE: z.string().transform((value, context) => {
    try {
      return parseRegistrationDeadline(value);
    } catch (error) {
      context.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "Invalid deadline.",
      });
      return z.NEVER;
    }
  }),
  APPLICANT_LOOKUP_HMAC_KEY: z.string().min(32),
  APPLICANT_LOOKUP_HASH_VERSION: z.coerce.number().int().positive().default(2),
  APPLICANT_ENCRYPTION_KEY_ID: z.string().min(1),
  APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL: z.string().min(1),
  RECAPTCHA_SITE_KEY: z.string().min(1),
  RECAPTCHA_PROJECT_ID: z.string().min(1).optional(),
  RECAPTCHA_API_KEY: z.string().min(1),
  RECAPTCHA_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
  MAPY_API_KEY: z.string().min(1),
  GMAIL_SMTP_HOST: z.literal("smtp.gmail.com").optional(),
  GMAIL_SMTP_PORT: z.coerce
    .number()
    .int()
    .refine((value) => value === 587, {
      message: "GMAIL_SMTP_PORT must be 587.",
    })
    .optional(),
  GMAIL_SMTP_USERNAME: z.literal("sender@example.com").optional(),
  GMAIL_SMTP_APP_PASSWORD: z.string().length(16).optional(),
  GMAIL_EMAIL_FROM: z.literal("sender@example.com").optional(),
});

const databaseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
});

const workerEnvSchema = databaseEnvSchema.extend({
  GMAIL_SMTP_HOST: z.literal("smtp.gmail.com"),
  GMAIL_SMTP_PORT: z.coerce
    .number()
    .int()
    .refine((value) => value === 587, {
      message: "GMAIL_SMTP_PORT must be 587.",
    }),
  GMAIL_SMTP_USERNAME: z.literal("sender@example.com"),
  GMAIL_SMTP_APP_PASSWORD: z.string().length(16),
  GMAIL_EMAIL_FROM: z.literal("sender@example.com"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type EmailDeliveryEnv = z.infer<typeof workerEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(
  overrides?: Partial<NodeJS.ProcessEnv>,
): ServerEnv {
  if (!overrides && cachedEnv) {
    return cachedEnv;
  }

  let environment: NodeJS.ProcessEnv;
  try {
    environment = resolveSecretFileEnvironment({
      ...process.env,
      ...overrides,
    }) as NodeJS.ProcessEnv;
  } catch {
    throw new Error(
      "Invalid server environment: secret file configuration is invalid.",
    );
  }

  const parsed = serverEnvSchema.safeParse(environment);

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

function resolveRuntimeEnvironment(
  overrides?: Partial<NodeJS.ProcessEnv>,
): NodeJS.ProcessEnv {
  try {
    return resolveSecretFileEnvironment({
      ...process.env,
      ...overrides,
    }) as NodeJS.ProcessEnv;
  } catch {
    throw new Error(
      "Invalid runtime environment: secret file configuration is invalid.",
    );
  }
}

function parseEnvironment<T extends z.ZodType>(
  schema: T,
  environment: NodeJS.ProcessEnv,
  scope: string,
): z.infer<T> {
  const parsed = schema.safeParse(environment);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid ${scope} environment: ${formatted}`);
  }
  return parsed.data;
}

export function getDatabaseUrl(overrides?: Partial<NodeJS.ProcessEnv>): string {
  return parseEnvironment(
    databaseEnvSchema,
    resolveRuntimeEnvironment(overrides),
    "database",
  ).DATABASE_URL;
}

export function getWorkerEnv(
  overrides?: Partial<NodeJS.ProcessEnv>,
): EmailDeliveryEnv {
  return parseEnvironment(
    workerEnvSchema,
    resolveRuntimeEnvironment(overrides),
    "worker",
  );
}

export function getEmailDeliveryEnv(
  env: Pick<
    ServerEnv,
    | "DATABASE_URL"
    | "GMAIL_SMTP_HOST"
    | "GMAIL_SMTP_PORT"
    | "GMAIL_SMTP_USERNAME"
    | "GMAIL_SMTP_APP_PASSWORD"
    | "GMAIL_EMAIL_FROM"
  > = getWorkerEnv(),
): EmailDeliveryEnv {
  if (
    !env.GMAIL_SMTP_HOST ||
    !env.GMAIL_SMTP_PORT ||
    !env.GMAIL_SMTP_USERNAME ||
    !env.GMAIL_SMTP_APP_PASSWORD ||
    !env.GMAIL_EMAIL_FROM
  ) {
    throw new Error(
      "Invalid email delivery environment: Gmail SMTP configuration is incomplete.",
    );
  }

  return {
    DATABASE_URL: env.DATABASE_URL,
    GMAIL_SMTP_HOST: env.GMAIL_SMTP_HOST,
    GMAIL_SMTP_PORT: env.GMAIL_SMTP_PORT,
    GMAIL_SMTP_USERNAME: env.GMAIL_SMTP_USERNAME,
    GMAIL_SMTP_APP_PASSWORD: env.GMAIL_SMTP_APP_PASSWORD,
    GMAIL_EMAIL_FROM: env.GMAIL_EMAIL_FROM,
  } as EmailDeliveryEnv;
}
