import { z } from "zod";

export const ADMIN_PASSWORD_MIN_LENGTH = 8;

export const adminLoginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(ADMIN_PASSWORD_MIN_LENGTH).max(256),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
