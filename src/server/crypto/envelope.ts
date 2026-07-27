import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface EncryptionContext {
  keyHex: string;
  keyId: string;
  version: number;
}

export interface EncryptedEnvelope {
  ciphertext: Uint8Array<ArrayBuffer>;
  keyId: string;
  version: number;
}

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function sealJsonPayload<T extends object>(payload: T, context: EncryptionContext): EncryptedEnvelope {
  const iv = randomBytes(IV_LENGTH);
  const key = Buffer.from(context.keyHex, "hex");
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: Buffer.concat([iv, authTag, ciphertext]) as unknown as Uint8Array<ArrayBuffer>,
    keyId: context.keyId,
    version: context.version,
  };
}

export function openJsonPayload<T>(envelope: EncryptedEnvelope, context: EncryptionContext): T {
  if (envelope.keyId !== context.keyId || envelope.version !== context.version) {
    throw new Error("Unsupported envelope key metadata.");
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
