import { createHmac, timingSafeEqual } from "node:crypto";

export const RECAPTCHA_TEST_OVERRIDE_HEADER = "x-ovk-recaptcha-override";
export const RECAPTCHA_TEST_OVERRIDE_SIGNATURE_HEADER = "x-ovk-recaptcha-override-signature";
export const DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET = "ovk-recaptcha-test-override";

export type RecaptchaTestOverrideMode =
  | "ok"
  | "low_score"
  | "unexpected_action"
  | "invalid_token"
  | "hostname_mismatch"
  | "backend_error";

export interface RecaptchaTestOverridePayload {
  mode: RecaptchaTestOverrideMode;
  hostname?: string | undefined;
  action?: string | undefined;
  score?: number | undefined;
}

export interface ParsedRecaptchaTestOverride {
  payload: RecaptchaTestOverridePayload;
  rawPayload: string;
}

export function serializeRecaptchaTestOverride(payload: RecaptchaTestOverridePayload): string {
  return JSON.stringify(payload);
}

export function signRecaptchaTestOverride(rawPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(rawPayload).digest("hex");
}

export function createRecaptchaTestOverrideHeaders(
  payload: RecaptchaTestOverridePayload,
  secret: string,
): Record<string, string> {
  const rawPayload = serializeRecaptchaTestOverride(payload);

  return {
    [RECAPTCHA_TEST_OVERRIDE_HEADER]: rawPayload,
    [RECAPTCHA_TEST_OVERRIDE_SIGNATURE_HEADER]: signRecaptchaTestOverride(rawPayload, secret),
  };
}

export function parseRecaptchaTestOverrideHeaders(
  headers: Headers | undefined,
  secret: string | undefined,
): ParsedRecaptchaTestOverride | null {
  if (!headers || !secret) {
    return null;
  }

  const rawPayload = headers.get(RECAPTCHA_TEST_OVERRIDE_HEADER)?.trim() ?? "";
  const signature = headers.get(RECAPTCHA_TEST_OVERRIDE_SIGNATURE_HEADER)?.trim() ?? "";

  if (!rawPayload || !signature) {
    return null;
  }

  const expectedSignature = signRecaptchaTestOverride(rawPayload, secret);

  if (!isSignatureMatch(signature, expectedSignature)) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawPayload) as Partial<RecaptchaTestOverridePayload>;

    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.mode !== "string" ||
      !isSupportedMode(parsed.mode)
    ) {
      return null;
    }

    return {
      payload: {
        mode: parsed.mode,
        hostname: typeof parsed.hostname === "string" ? parsed.hostname : undefined,
        action: typeof parsed.action === "string" ? parsed.action : undefined,
        score: typeof parsed.score === "number" ? parsed.score : undefined,
      },
      rawPayload,
    };
  } catch {
    return null;
  }
}

function isSupportedMode(mode: string): mode is RecaptchaTestOverrideMode {
  return (
    mode === "ok" ||
    mode === "low_score" ||
    mode === "unexpected_action" ||
    mode === "invalid_token" ||
    mode === "hostname_mismatch" ||
    mode === "backend_error"
  );
}

function isSignatureMatch(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, "hex");
  const expectedBytes = Buffer.from(expected, "hex");

  if (actualBytes.length !== expectedBytes.length) {
    return false;
  }

  return timingSafeEqual(actualBytes, expectedBytes);
}
