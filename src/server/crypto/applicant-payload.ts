import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface ApplicantEncryptionContext {
  keyHex: string;
  keyId: string;
  version: number;
}

export interface ApplicantEnvelope {
  ciphertext: Buffer;
  keyId: string;
  version: number;
}

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function sealApplicantPayload(
  payload: Record<string, unknown>,
  context: ApplicantEncryptionContext,
): ApplicantEnvelope {
  const iv = randomBytes(IV_LENGTH);
  const key = Buffer.from(context.keyHex, "hex");
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: Buffer.concat([iv, authTag, ciphertext]),
    keyId: context.keyId,
    version: context.version,
  };
}

export function openApplicantPayload<T>(
  envelope: ApplicantEnvelope,
  context: ApplicantEncryptionContext,
): T {
  if (envelope.keyId !== context.keyId || envelope.version !== context.version) {
    throw new Error("Unsupported applicant envelope key metadata.");
  }

  const key = Buffer.from(context.keyHex, "hex");
  const iv = envelope.ciphertext.subarray(0, IV_LENGTH);
  const authTag = envelope.ciphertext.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = envelope.ciphertext.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  return JSON.parse(plaintext.toString("utf8")) as T;
}
