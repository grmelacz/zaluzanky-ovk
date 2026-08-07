import { z } from "zod";
import { adminApplicationFilterShape } from "@/lib/validation/admin-applications";

export const ADMIN_EXPORT_MAX_ROWS = 10_000;

export const adminApplicationExportSchema = z
  .object({
    format: z.enum(["csv", "xlsx"]),
    // A missing status intentionally means active records only.
    ...adminApplicationFilterShape,
    status: adminApplicationFilterShape.status.default("ACTIVE"),
  })
  .strict()
  .superRefine((value, context) => {
    if (Boolean(value.lookupKind) !== Boolean(value.lookupDigest)) {
      context.addIssue({ code: "custom", message: "Lookup kind and digest must be provided together." });
    }
  });

export type AdminApplicationExportInput = z.infer<
  typeof adminApplicationExportSchema
>;
