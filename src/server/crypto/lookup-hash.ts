import { createHash } from "node:crypto";
import { createLookupHash } from "@/lib/crypto/lookups";
import type { LookupKind } from "@/lib/crypto/lookup-digest";

export const LOOKUP_HMAC_V3_VERSION = 3;
const lookupKeySchema = /^[A-Za-z0-9_-]{43}$/;

export function parseLookupHmacKey(value: string): Buffer {
  if (!lookupKeySchema.test(value))
    throw new Error("Lookup HMAC key must be canonical 32-byte base64url.");
  const key = Buffer.from(value, "base64url");
  if (key.byteLength !== 32 || key.toString("base64url") !== value)
    throw new Error("Lookup HMAC key must be canonical 32-byte base64url.");
  return key;
}

function createLookupDigest(kind: LookupKind, normalizedValue: string): string {
  return createHash("sha256")
    .update(`ovk-admin-lookup-v2\0${kind}\0${normalizedValue}`, "utf8")
    .digest("hex");
}

export function createLookupV2Hash(
  kind: LookupKind,
  normalizedValue: string,
  secret: string,
): string {
  return createLookupHash(
    `ovk-admin-lookup-v2\0${kind}\0${createLookupDigest(kind, normalizedValue)}`,
    secret,
  );
}

export function createLookupV2HashFromDigest(
  kind: LookupKind,
  digest: string,
  secret: string,
): string {
  return createLookupHash(`ovk-admin-lookup-v2\0${kind}\0${digest}`, secret);
}

/** The locked Phase 9.8 contract. Version 2 remains only for pre-cutover rows. */
export function createLookupV3Hash(
  kind: LookupKind,
  normalizedValue: string,
  key: string,
): string {
  return createLookupHash(
    `ovk-lookup-hmac-v1\0${kind}\0${normalizedValue}`,
    parseLookupHmacKey(key),
  );
}

export function createRuntimeLookupHash(
  kind: LookupKind,
  normalizedValue: string,
  key: string,
  version: number,
): string {
  if (version === 2) return createLookupV2Hash(kind, normalizedValue, key);
  if (version === LOOKUP_HMAC_V3_VERSION)
    return createLookupV3Hash(kind, normalizedValue, key);
  throw new Error("Unsupported applicant lookup hash version.");
}
