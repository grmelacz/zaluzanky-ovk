import { z } from "zod";

export const adminLoginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(12).max(256),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
