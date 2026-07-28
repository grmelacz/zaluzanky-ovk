import type { ServerEnv } from "@/server/config/env";
import {
  PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
  PUBLIC_REGISTRATION_RECAPTCHA_MIN_SCORE,
} from "@/lib/recaptcha/public-registration";
import {
  parseRecaptchaTestOverrideHeaders,
  type RecaptchaTestOverridePayload,
} from "@/lib/recaptcha/test-override";

export const RECAPTCHA_ENTERPRISE_SITE_VERIFY_URL =
  "https://recaptchaenterprise.googleapis.com/v1/projects";

export type RecaptchaVerificationFailureCode =
  | "network_error"
  | "bad_response"
  | "invalid_token"
  | "unexpected_action"
  | "hostname_mismatch"
  | "low_score";

export interface RecaptchaVerificationSuccess {
  ok: true;
  hostname: string;
  action: string | null;
  score: number;
  challengeTimestamp: Date | null;
}

export interface RecaptchaVerificationFailure {
  ok: false;
  code: RecaptchaVerificationFailureCode;
  reason: RecaptchaVerificationFailureCode;
  errorCodes: string[];
  hostname: string | null;
  action: string | null;
  score: number | null;
  httpStatus?: number;
  responseBody?: string | null;
}

export type RecaptchaVerificationResult =
  | RecaptchaVerificationSuccess
  | RecaptchaVerificationFailure;

interface VerifyRecaptchaTokenArgs {
  responseToken: string;
  remoteIp?: string | null;
}

interface RecaptchaEnterpriseAssessmentResponse {
  tokenProperties?: {
    valid?: boolean;
    invalidReason?: string;
    hostname?: string;
    action?: string;
    createTime?: string;
    expectedAction?: string;
  };
  riskAnalysis?: {
    score?: number;
    reasons?: string[];
  };
}

interface CreateRecaptchaEnterpriseVerifierArgs {
  env: ServerEnv;
  requestHeaders?: Headers | undefined;
  fetchImpl?: typeof fetch;
}

export type RecaptchaVerifier = (
  args: VerifyRecaptchaTokenArgs,
) => Promise<RecaptchaVerificationResult>;

export function createRecaptchaEnterpriseVerifier({
  env,
  requestHeaders,
  fetchImpl = fetch,
}: CreateRecaptchaEnterpriseVerifierArgs): RecaptchaVerifier {
  const overrideEnabled = env.NODE_ENV !== "production" && env.RECAPTCHA_TEST_OVERRIDE_ENABLED;
  const override = parseRecaptchaTestOverrideHeaders(
    requestHeaders,
    overrideEnabled ? env.RECAPTCHA_TEST_OVERRIDE_SECRET : undefined,
  );

  if (override) {
    return async () => mapRecaptchaTestOverrideToResult(override.payload, env);
  }

  const projectId = env.RECAPTCHA_PROJECT_ID;
  const apiKey = env.RECAPTCHA_API_KEY;
  const allowedHostnames = new Set(
    env.NODE_ENV === "production"
      ? [new URL(env.OVK_BASE_URL).hostname.toLowerCase()]
      : [
          new URL(env.OVK_BASE_URL).hostname.toLowerCase(),
          "localhost",
          "127.0.0.1",
        ],
  );

  if (!projectId || !apiKey) {
    return async () => ({
      ok: false,
      code: "bad_response",
      reason: "bad_response",
      errorCodes: ["missing-enterprise-config"],
      hostname: null,
      action: null,
      score: null,
    });
  }

  return async ({ responseToken, remoteIp }) =>
    verifyRecaptchaEnterpriseToken({
      apiKey,
      projectId,
      siteKey: env.RECAPTCHA_SITE_KEY,
      responseToken,
      expectedAction: env.RECAPTCHA_EXPECTED_ACTION ?? PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
      allowedHostnames,
      minScore: env.RECAPTCHA_MIN_SCORE ?? PUBLIC_REGISTRATION_RECAPTCHA_MIN_SCORE,
      ...(remoteIp !== undefined ? { remoteIp } : {}),
      fetchImpl,
    });
}

async function verifyRecaptchaEnterpriseToken({
  apiKey,
  projectId,
  siteKey,
  responseToken,
  expectedAction,
  allowedHostnames,
  minScore,
  remoteIp,
  fetchImpl,
}: {
  apiKey: string;
  projectId: string;
  siteKey: string;
  responseToken: string;
  expectedAction: string;
  allowedHostnames: Set<string>;
  minScore: number;
  remoteIp?: string | null | undefined;
  fetchImpl: typeof fetch;
}): Promise<RecaptchaVerificationResult> {
  const response = await safeFetchAssessment({
    apiKey,
    projectId,
    siteKey,
    responseToken,
    expectedAction,
    ...(remoteIp !== undefined ? { remoteIp } : {}),
    fetchImpl,
  });

  if (response.kind === "network_error") {
    return response.result;
  }

  if (response.kind === "bad_response") {
    return response.result;
  }

  const assessment = response.assessment;
  const tokenProperties = assessment.tokenProperties ?? {};
  const riskAnalysis = assessment.riskAnalysis ?? {};
  const hostname = typeof tokenProperties.hostname === "string" ? tokenProperties.hostname : null;
  const action =
    typeof tokenProperties.action === "string" && tokenProperties.action.trim().length > 0
      ? tokenProperties.action
      : null;
  const score = typeof riskAnalysis.score === "number" ? riskAnalysis.score : null;
  const errorCodes = tokenProperties.invalidReason ? [tokenProperties.invalidReason] : [];

  if (!tokenProperties.valid) {
    return {
      ok: false,
      code: "invalid_token",
      reason: "invalid_token",
      errorCodes,
      hostname,
      action,
      score,
    };
  }

  if (!hostname || !allowedHostnames.has(hostname)) {
    return {
      ok: false,
      code: "hostname_mismatch",
      reason: "hostname_mismatch",
      errorCodes,
      hostname,
      action,
      score,
    };
  }

  // Explicitly rendered Enterprise checkbox widgets can verify successfully without echoing an
  // action in tokenProperties. Keep rejecting real mismatches, but don't fail a valid checkbox
  // assessment solely because Google omitted the action.
  if (action && action !== expectedAction) {
    return {
      ok: false,
      code: "unexpected_action",
      reason: "unexpected_action",
      errorCodes,
      hostname,
      action,
      score,
    };
  }

  if (score === null || Number.isNaN(score)) {
    return {
      ok: false,
      code: "bad_response",
      reason: "bad_response",
      errorCodes,
      hostname,
      action,
      score: null,
    };
  }

  if (score < minScore) {
    return {
      ok: false,
      code: "low_score",
      reason: "low_score",
      errorCodes,
      hostname,
      action,
      score,
    };
  }

  const challengeTimestamp =
    typeof tokenProperties.createTime === "string" ? new Date(tokenProperties.createTime) : null;

  return {
    ok: true,
    hostname,
    action,
    score,
    challengeTimestamp:
      challengeTimestamp && !Number.isNaN(challengeTimestamp.getTime()) ? challengeTimestamp : null,
  };
}

async function safeFetchAssessment({
  apiKey,
  projectId,
  siteKey,
  responseToken,
  expectedAction,
  remoteIp,
  fetchImpl,
}: {
  apiKey: string;
  projectId: string;
  siteKey: string;
  responseToken: string;
  expectedAction: string;
  remoteIp?: string | null | undefined;
  fetchImpl: typeof fetch;
}): Promise<
  | {
      kind: "assessment";
      assessment: RecaptchaEnterpriseAssessmentResponse;
    }
  | {
      kind: "bad_response";
      result: RecaptchaVerificationFailure;
    }
  | {
      kind: "network_error";
      result: RecaptchaVerificationFailure;
    }
> {
  const endpoint = `${RECAPTCHA_ENTERPRISE_SITE_VERIFY_URL}/${encodeURIComponent(projectId)}/assessments?key=${encodeURIComponent(apiKey)}`;

  let response: Response;

  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event: {
          token: responseToken,
          siteKey,
          expectedAction,
          userIpAddress: remoteIp ?? undefined,
        },
      }),
    });
  } catch {
    return {
      kind: "network_error",
      result: {
        ok: false,
        code: "network_error",
        reason: "network_error",
        errorCodes: [],
        hostname: null,
        action: null,
        score: null,
        responseBody: null,
      },
    };
  }

  const responseText = await response.text();

  try {
    if (!response.ok) {
      return {
        kind: "bad_response",
        result: {
          ok: false,
          code: "bad_response",
          reason: "bad_response",
          errorCodes: [],
          hostname: null,
          action: null,
          score: null,
          httpStatus: response.status,
          responseBody: responseText.slice(0, 1000),
        },
      };
    }

    const assessment = JSON.parse(responseText) as RecaptchaEnterpriseAssessmentResponse;

    return {
      kind: "assessment",
      assessment,
    };
  } catch {
    return {
      kind: "network_error",
      result: {
        ok: false,
        code: "bad_response",
        reason: "bad_response",
        errorCodes: [],
        hostname: null,
        action: null,
        score: null,
        httpStatus: response.status,
        responseBody: responseText.slice(0, 1000),
      },
    };
  }
}

function mapRecaptchaTestOverrideToResult(
  payload: RecaptchaTestOverridePayload,
  env: ServerEnv,
): RecaptchaVerificationResult {
  const hostname = payload.hostname ?? new URL(env.OVK_BASE_URL).hostname.toLowerCase();
  const action = payload.action ?? env.RECAPTCHA_EXPECTED_ACTION ?? PUBLIC_REGISTRATION_RECAPTCHA_ACTION;
  const score =
    typeof payload.score === "number"
      ? payload.score
      : payload.mode === "ok"
        ? Math.max(env.RECAPTCHA_MIN_SCORE ?? PUBLIC_REGISTRATION_RECAPTCHA_MIN_SCORE, 0.8)
        : 0.1;

  switch (payload.mode) {
    case "ok":
      return {
        ok: true,
        hostname,
        action,
        score,
        challengeTimestamp: new Date(),
      };
    case "low_score":
      return {
        ok: false,
        code: "low_score",
        reason: "low_score",
        errorCodes: ["test-override"],
        hostname,
        action,
        score,
      };
    case "unexpected_action":
      return {
        ok: false,
        code: "unexpected_action",
        reason: "unexpected_action",
        errorCodes: ["test-override"],
        hostname,
        action,
        score,
      };
    case "invalid_token":
      return {
        ok: false,
        code: "invalid_token",
        reason: "invalid_token",
        errorCodes: ["test-override"],
        hostname,
        action,
        score,
      };
    case "hostname_mismatch":
      return {
        ok: false,
        code: "hostname_mismatch",
        reason: "hostname_mismatch",
        errorCodes: ["test-override"],
        hostname,
        action,
        score,
      };
    case "backend_error":
      return {
        ok: false,
        code: "network_error",
        reason: "network_error",
        errorCodes: ["test-override"],
        hostname: null,
        action: null,
        score: null,
      };
  }
}
