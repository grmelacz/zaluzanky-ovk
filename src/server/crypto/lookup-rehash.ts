import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ServerEnv } from "@/server/config/env";
import { openApplicantPayload } from "@/server/crypto/applicant-payload";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";

const applicantLookupSchema = z.object({
  email: z.email(),
  phoneE164: z.string().min(1),
});

export async function rehashApplicationLookups(
  prisma: PrismaClient,
  env: ServerEnv,
  apply: boolean,
): Promise<{ applications: number; applied: boolean }> {
  const rows = await prisma.application.findMany({
    select: {
      id: true,
      encryptedPayload: true,
      encryptionVersion: true,
      encryptionKeyId: true,
      lookupHashVersion: true,
    },
    orderBy: { id: "asc" },
  });
  if (rows.some((row) => row.lookupHashVersion !== 1)) {
    throw new Error("Lookup rehash requires every application to use lookup hash version 1.");
  }
  const updates = rows.map((row) => {
    const payload = applicantLookupSchema.parse(openApplicantPayload({
      ciphertext: row.encryptedPayload as Uint8Array<ArrayBuffer>,
      version: row.encryptionVersion,
      keyId: row.encryptionKeyId,
    }, {
      keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
      keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      version: 1,
    }));
    return {
      id: row.id,
      emailHash: createLookupV2Hash("email", normalizeEmail(payload.email), env.APPLICANT_LOOKUP_HMAC_KEY),
      phoneHash: createLookupV2Hash("phone", normalizePhone(payload.phoneE164), env.APPLICANT_LOOKUP_HMAC_KEY),
    };
  });
  if (apply) {
    await prisma.$transaction(async (tx) => {
      for (const update of updates) {
        await tx.application.update({
          where: { id: update.id },
          data: { ...update, lookupHashVersion: 2 },
        });
      }
    });
  }
  return { applications: updates.length, applied: apply };
}
