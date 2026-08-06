import "dotenv/config";
import { z } from "zod";
import { getPrismaClient } from "@/server/db/client";
import { reEncryptJsonEnvelope } from "@/server/crypto/re-encryption";

const input = z.object({
  OVK_REKEY_OLD_KEY_HEX: z.string().length(64),
  OVK_REKEY_OLD_KEY_ID: z.string().min(1),
  APPLICANT_ENCRYPTION_KEY_HEX: z.string().length(64),
  APPLICANT_ENCRYPTION_KEY_ID: z.string().min(1),
  OVK_REKEY_APPLY: z.literal("true").optional(),
}).parse(process.env);
const oldContext = { keyHex: input.OVK_REKEY_OLD_KEY_HEX, keyId: input.OVK_REKEY_OLD_KEY_ID, version: 1 };
const newContext = { keyHex: input.APPLICANT_ENCRYPTION_KEY_HEX, keyId: input.APPLICANT_ENCRYPTION_KEY_ID, version: 1 };
if (oldContext.keyId === newContext.keyId) throw new Error("Old and new encryption key IDs must differ.");

const prisma = getPrismaClient();
const [applications, outbox] = await Promise.all([
  prisma.application.findMany({ select: { id: true, encryptedPayload: true, encryptionVersion: true, encryptionKeyId: true } }),
  prisma.emailOutbox.findMany({ select: { id: true, payloadCiphertext: true, encryptionVersion: true, encryptionKeyId: true } }),
]);
const transformedApplications = applications.map((row) => ({ id: row.id, envelope: reEncryptJsonEnvelope({ ciphertext: row.encryptedPayload as Uint8Array<ArrayBuffer>, version: row.encryptionVersion, keyId: row.encryptionKeyId }, oldContext, newContext) }));
const transformedOutbox = outbox.map((row) => ({ id: row.id, envelope: reEncryptJsonEnvelope({ ciphertext: row.payloadCiphertext as Uint8Array<ArrayBuffer>, version: row.encryptionVersion, keyId: row.encryptionKeyId }, oldContext, newContext) }));

if (input.OVK_REKEY_APPLY !== "true") {
  console.info(JSON.stringify({ event: "encryption_rekey_validated", applications: applications.length, outbox: outbox.length }));
  await prisma.$disconnect();
  process.exit(0);
}
await prisma.$transaction(async (tx) => {
  for (const row of transformedApplications) {
    await tx.application.update({ where: { id: row.id }, data: { encryptedPayload: row.envelope.ciphertext, encryptionVersion: row.envelope.version, encryptionKeyId: row.envelope.keyId } });
  }
  for (const row of transformedOutbox) {
    await tx.emailOutbox.update({ where: { id: row.id }, data: { payloadCiphertext: row.envelope.ciphertext, encryptionVersion: row.envelope.version, encryptionKeyId: row.envelope.keyId } });
  }
});
console.info(JSON.stringify({ event: "encryption_rekey_applied", applications: applications.length, outbox: outbox.length }));
await prisma.$disconnect();
