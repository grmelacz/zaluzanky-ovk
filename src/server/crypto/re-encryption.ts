import type { EncryptionContext, EncryptedEnvelope } from "@/server/crypto/envelope";
import { openJsonPayload, sealJsonPayload } from "@/server/crypto/envelope";

/**
 * Maintenance-only helper. Runtime code deliberately remains single-key.
 */
export function reEncryptJsonEnvelope(
  envelope: EncryptedEnvelope,
  oldContext: EncryptionContext,
  newContext: EncryptionContext,
): EncryptedEnvelope {
  return sealJsonPayload(openJsonPayload<Record<string, unknown>>(envelope, oldContext), newContext);
}
