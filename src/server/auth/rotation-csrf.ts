import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const TOKEN_TTL_SECONDS = 10 * 60;
const nonceSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const tokenSchema = z
  .string()
  .regex(/^[0-9]{1,10}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/);

function signature(input: {
  adminId: string;
  sessionToken: string;
  issuedAtSeconds: number;
  nonce: string;
  secret: string;
}): string {
  return createHmac("sha256", input.secret)
    .update(
      `ovk-rotation-csrf-v1\0${input.adminId}\0${input.sessionToken}\0${input.issuedAtSeconds}\0${input.nonce}`,
      "utf8",
    )
    .digest("base64url");
}

export function createRotationCsrfToken(input: {
  adminId: string;
  sessionToken: string;
  secret: string;
  now?: Date;
}): string {
  const issuedAtSeconds = Math.floor(
    (input.now ?? new Date()).getTime() / 1000,
  );
  const nonce = randomBytes(32).toString("base64url");
  return `${issuedAtSeconds}.${nonce}.${signature({ ...input, issuedAtSeconds, nonce })}`;
}

export function verifyRotationCsrfToken(input: {
  token: string;
  adminId: string;
  sessionToken: string;
  secret: string;
  now?: Date;
}): boolean {
  const parsed = tokenSchema.safeParse(input.token);
  if (!parsed.success) return false;
  const [issuedAtValue, nonce, suppliedSignature] = parsed.data.split(".");
  if (
    !issuedAtValue ||
    !nonce ||
    !suppliedSignature ||
    !nonceSchema.safeParse(nonce).success
  )
    return false;
  const issuedAtSeconds = Number(issuedAtValue);
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (
    !Number.isSafeInteger(issuedAtSeconds) ||
    issuedAtSeconds > nowSeconds + 30 ||
    nowSeconds - issuedAtSeconds > TOKEN_TTL_SECONDS
  )
    return false;
  const expectedSignature = signature({ ...input, issuedAtSeconds, nonce });
  return timingSafeEqual(
    Buffer.from(suppliedSignature, "base64url"),
    Buffer.from(expectedSignature, "base64url"),
  );
}

export function sessionTokenFromCookie(
  cookieHeader: string | null,
  secureCookies: boolean,
): string | null {
  if (!cookieHeader) return null;
  const expectedName = secureCookies
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";
  for (const segment of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = segment.trim().split("=");
    if (rawName === expectedName && rawValue.length > 0)
      return rawValue.join("=");
  }
  return null;
}
