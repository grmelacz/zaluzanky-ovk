import { z } from "zod";

export const publicApplicationSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  dateOfBirth: z.iso.date(),
  residenceAddress: z.string().trim().min(1).max(400),
  phone: z.string().trim().min(7).max(40),
  email: z.email().trim().toLowerCase(),
  districtId: z.string().trim().min(1),
  precinctId: z.string().trim().min(1),
  gdprConsent: z.literal(true),
  recaptchaToken: z.string().trim().min(1),
});

export type PublicApplicationInput = z.infer<typeof publicApplicationSchema>;
