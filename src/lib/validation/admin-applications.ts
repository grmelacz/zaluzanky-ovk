import { z } from "zod";

export const ADMIN_APPLICATION_PAGE_SIZE = 25;
export const ADMIN_APPLICATION_MAX_PAGE_SIZE = 50;

export const adminApplicationStatusSchema = z.enum([
  "ALL",
  "ACTIVE",
  "RELEASED",
]);

export const adminApplicationListSchema = z.object({
  status: adminApplicationStatusSchema.default("ALL"),
  pollingPlaceId: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  cityQuarterId: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  lookup: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().trim().min(1).max(254).optional(),
  ),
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
});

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
