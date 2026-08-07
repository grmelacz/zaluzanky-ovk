import { createHash } from "node:crypto";
import { createLookupHash } from "@/lib/crypto/lookups";
import type { LookupKind } from "@/lib/crypto/lookup-digest";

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
