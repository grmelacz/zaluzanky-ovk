import { z } from "zod";

export const ADMIN_APPLICATION_PAGE_SIZE = 25;
export const ADMIN_APPLICATION_MAX_PAGE_SIZE = 50;

export const adminApplicationStatusSchema = z.enum([
  "ALL",
  "ACTIVE",
  "RELEASED",
]);

export const adminApplicationFilterShape = {
  status: adminApplicationStatusSchema.optional(),
  pollingPlaceId: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  municipalPartCode: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{2}$/u)
      .optional(),
  ),
};

export const adminApplicationFilterSchema = z
  .object(adminApplicationFilterShape)
  .strict();

export const adminApplicationListSchema = z
  .object({
    ...adminApplicationFilterShape,
    cursor: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(1).max(512).optional(),
    ),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_APPLICATION_MAX_PAGE_SIZE)
      .default(ADMIN_APPLICATION_PAGE_SIZE),
  })
  .strict();

// The list schema accepts a cursor but the export schema deliberately does not.

export const releaseApplicationSchema = z.object({
  applicationId: z.string().cuid(),
  releaseReason: z
    .string()
    .trim()
    .min(3, "Uveď důvod uvolnění alespoň třemi znaky.")
    .max(500, "Důvod uvolnění může mít nejvýše 500 znaků."),
});

export type AdminApplicationStatusFilter = z.infer<
  typeof adminApplicationStatusSchema
>;
export type AdminApplicationListInput = z.infer<
  typeof adminApplicationListSchema
>;

export const adminApplicationSearchSchema = z
  .object({
    applicationId: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().cuid().optional(),
    ),
    lookupValue: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().trim().max(320).optional(),
    ),
  })
  .strict()
  .refine((value) => Boolean(value.applicationId || value.lookupValue), {
    message: "Zadej číslo přihlášky nebo e-mail či telefon.",
  });

export type AdminApplicationSearchInput = z.infer<
  typeof adminApplicationSearchSchema
>;
