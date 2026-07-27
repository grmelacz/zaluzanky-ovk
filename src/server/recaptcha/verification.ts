export const RECAPTCHA_SITE_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";
export const GOOGLE_RECAPTCHA_V2_TEST_SECRET_KEY = "redacted-test-or-site-key";
export const GOOGLE_RECAPTCHA_V2_TEST_HOSTNAME = "testkey.google.com";

export type RecaptchaVerificationFailureCode =
  | "network_error"
  | "bad_response"
  | "hostname_mismatch"
  | "missing-input-secret"
  | "invalid-input-secret"
  | "missing-input-response"
  | "invalid-input-response"
  | "bad-request"
  | "timeout-or-duplicate";

export interface RecaptchaVerificationSuccess {
  ok: true;
  hostname: string;
  challengeTimestamp: Date | null;
}

export interface RecaptchaVerificationFailure {
  ok: false;
  code: RecaptchaVerificationFailureCode;
  errorCodes: string[];
  hostname: string | null;
}

export type RecaptchaVerificationResult =
  | RecaptchaVerificationSuccess
  | RecaptchaVerificationFailure;

interface VerifyRecaptchaTokenArgs {
  secretKey: string;
  responseToken: string;
  expectedHostname: string;
  remoteIp?: string | null;
  fetchImpl?: typeof fetch;
}

interface SiteVerifyResponse {
  success?: boolean;
  challenge_ts?: string;
  hostname?: string;
  "error-codes"?: string[];
}

export async function verifyRecaptchaCheckboxToken({
  secretKey,
  responseToken,
  expectedHostname,
  remoteIp,
  fetchImpl = fetch,
}: VerifyRecaptchaTokenArgs): Promise<RecaptchaVerificationResult> {
  const formData = new URLSearchParams();
  formData.set("secret", secretKey);
  formData.set("response", responseToken);

  if (remoteIp) {
    formData.set("remoteip", remoteIp);
  }

  let response: Response;

  try {
    response = await fetchImpl(RECAPTCHA_SITE_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formData,
    });
  } catch {
    return {
      ok: false,
      code: "network_error",
      errorCodes: [],
      hostname: null,
    };
  }

  let parsed: SiteVerifyResponse;

  try {
    parsed = (await response.json()) as SiteVerifyResponse;
  } catch {
    return {
      ok: false,
      code: "bad_response",
      errorCodes: [],
      hostname: null,
    };
  }

  const errorCodes = parsed["error-codes"] ?? [];
  const hostname = typeof parsed.hostname === "string" ? parsed.hostname : null;

  if (!response.ok) {
    return {
      ok: false,
      code: errorCodes[0] === "timeout-or-duplicate" ? "timeout-or-duplicate" : "bad_response",
      errorCodes,
      hostname,
    };
  }

  if (!parsed.success) {
    const failureCode = mapFailureCode(errorCodes);

    return {
      ok: false,
      code: failureCode,
      errorCodes,
      hostname,
    };
  }

  const hostnameMatches =
    hostname === expectedHostname ||
    (secretKey === GOOGLE_RECAPTCHA_V2_TEST_SECRET_KEY && hostname === GOOGLE_RECAPTCHA_V2_TEST_HOSTNAME);

  if (!hostname || !hostnameMatches) {
    return {
      ok: false,
      code: "hostname_mismatch",
      errorCodes,
      hostname,
    };
  }

  const challengeTimestamp =
    typeof parsed.challenge_ts === "string" ? new Date(parsed.challenge_ts) : null;

  return {
    ok: true,
    hostname,
    challengeTimestamp:
      challengeTimestamp && !Number.isNaN(challengeTimestamp.getTime()) ? challengeTimestamp : null,
  };
}

function mapFailureCode(errorCodes: string[]): RecaptchaVerificationFailureCode {
  const firstCode = errorCodes[0];

  if (
    firstCode === "missing-input-secret" ||
    firstCode === "invalid-input-secret" ||
    firstCode === "missing-input-response" ||
    firstCode === "invalid-input-response" ||
    firstCode === "bad-request" ||
    firstCode === "timeout-or-duplicate"
  ) {
    return firstCode;
  }

  return "bad_response";
}
