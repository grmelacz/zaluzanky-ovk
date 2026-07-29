import { z } from "zod";
import { ADMIN_PASSWORD_MIN_LENGTH } from "./admin-auth";

export const adminCreateSchema = z
  .object({
    email: z.email().trim().toLowerCase(),
    password: z.string().min(ADMIN_PASSWORD_MIN_LENGTH).max(256),
    confirmPassword: z.string().min(ADMIN_PASSWORD_MIN_LENGTH).max(256),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Hesla se neshodují.",
  });

export type AdminCreateInput = z.infer<typeof adminCreateSchema>;
