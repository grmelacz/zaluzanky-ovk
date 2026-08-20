import { z } from "zod";

export const ADMIN_PASSWORD_MIN_LENGTH = 8;

export const adminLoginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(ADMIN_PASSWORD_MIN_LENGTH).max(256),
  recaptchaToken: z.string().min(1).max(16_384),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
