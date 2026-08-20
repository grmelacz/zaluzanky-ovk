import { z } from "zod";
import { lookupKindSchema } from "@/lib/crypto/lookup-digest";

export const ADMIN_APPLICATION_PAGE_SIZE = 25;
export const ADMIN_APPLICATION_MAX_PAGE_SIZE = 50;

export const adminApplicationStatusSchema = z.enum([
  "ALL",
  "ACTIVE",
  "RELEASED",
]);

export const adminApplicationFilterShape = {
  applicationId: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().cuid().optional(),
  ),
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
  lookupKind: z.preprocess(
    (value) => (value === "" ? undefined : value),
    lookupKindSchema.optional(),
  ),
  lookupValue: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).max(320).optional(),
  ),
};

function withLookupPairValidation<T extends z.ZodType>(schema: T): T {
  return schema.superRefine((value, context) => {
    const candidate = value as { lookupKind?: unknown; lookupValue?: unknown };
    if (Boolean(candidate.lookupKind) !== Boolean(candidate.lookupValue)) {
      context.addIssue({
        code: "custom",
        message: "Lookup kind and value must be provided together.",
      });
    }
  }) as T;
}

export const adminApplicationFilterSchema = withLookupPairValidation(
  z.object(adminApplicationFilterShape).strict(),
);

export const adminApplicationListSchema = withLookupPairValidation(
  z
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
    .strict(),
);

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
    applicationId: z.preprocess((value) => value === "" ? undefined : value, z.string().cuid().optional()),
    lookupValue: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().max(320).optional()),
  })
  .strict()
  .refine((value) => Boolean(value.applicationId || value.lookupValue), {
    message: "Zadej číslo přihlášky nebo e-mail či telefon.",
  });

export type AdminApplicationSearchInput = z.infer<typeof adminApplicationSearchSchema>;
