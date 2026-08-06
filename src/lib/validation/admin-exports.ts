import { z } from "zod";
import { adminApplicationStatusSchema } from "@/lib/validation/admin-applications";

export const ADMIN_EXPORT_MAX_ROWS = 10_000;

const optionalString = (maximum: number) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().trim().min(1).max(maximum).optional(),
  );

export const adminApplicationExportSchema = z
  .object({
    format: z.enum(["csv", "xlsx"]),
    // A missing status intentionally means active records only.
    status: adminApplicationStatusSchema.default("ACTIVE"),
    cityQuarterId: optionalString(128),
    pollingPlaceId: optionalString(128),
    lookup: optionalString(254),
  })
  .strict();

export type AdminApplicationExportInput = z.infer<
  typeof adminApplicationExportSchema
>;
