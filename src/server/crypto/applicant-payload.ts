import type { EncryptionContext, EncryptedEnvelope } from "./envelope";
import { openJsonPayload, sealJsonPayload } from "./envelope";

export type ApplicantEncryptionContext = EncryptionContext;
export type ApplicantEnvelope = EncryptedEnvelope;

export function sealApplicantPayload(
  payload: Record<string, unknown>,
  context: ApplicantEncryptionContext,
): ApplicantEnvelope {
  return sealJsonPayload(payload, context);
}

export function openApplicantPayload<T>(
  envelope: ApplicantEnvelope,
  context: ApplicantEncryptionContext,
): T {
  return openJsonPayload<T>(envelope, context);
}
