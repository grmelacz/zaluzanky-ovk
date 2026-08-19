import { createHmac } from "node:crypto";

export function createLookupHash(
  value: string,
  secret: string | Buffer,
): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}
