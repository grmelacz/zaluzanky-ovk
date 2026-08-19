import {
  CompactEncrypt,
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  type JWK,
} from "jose";
import { z } from "zod";

export const APPLICANT_JWE_VERSION = 2 as const;
export const APPLICANT_JWE_ALG = "ECDH-ES+A256KW" as const;
export const APPLICANT_JWE_ENC = "A256GCM" as const;
export const APPLICANT_JWE_TYP = "ovk-applicant+jwe" as const;

const base64urlPattern = /^[A-Za-z0-9_-]+$/;

const publicX25519JwkSchema = z
  .object({
    kty: z.literal("OKP"),
    crv: z.literal("X25519"),
    x: z.string().min(1),
  })
  .strict();

const publicEphemeralX25519JwkSchema = publicX25519JwkSchema;

export type ApplicantPublicJwk = z.infer<typeof publicX25519JwkSchema>;

export const applicantPayloadV2Schema = z
  .object({
    schemaVersion: z.literal(APPLICANT_JWE_VERSION),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    dateOfBirth: z.string().date(),
    residenceAddress: z.string().min(1),
    phoneE164: z.string().min(1),
    email: z.email(),
    precinctId: z.string().min(1),
    pollingPlaceId: z.string().min(1),
    gdprConsent: z.literal(true),
  })
  .strict();

export type ApplicantPayloadV2 = z.infer<typeof applicantPayloadV2Schema>;

export interface ApplicantJweContext {
  keyId: string;
  publicJwkB64url: string;
}

export interface ParsedApplicantJweHeader {
  alg: typeof APPLICANT_JWE_ALG;
  enc: typeof APPLICANT_JWE_ENC;
  kid: string;
  typ: typeof APPLICANT_JWE_TYP;
  epk: ApplicantPublicJwk;
}

function decodeCanonicalBase64url(value: string): Uint8Array {
  if (!base64urlPattern.test(value)) {
    throw new Error("Invalid base64url value.");
  }

  const decoded = Buffer.from(value, "base64url");
  if (decoded.length === 0 || decoded.toString("base64url") !== value) {
    throw new Error("Non-canonical base64url value.");
  }
  return decoded;
}

function parsePublicX25519Jwk(value: unknown): ApplicantPublicJwk {
  const jwk = publicX25519JwkSchema.parse(value);
  if (decodeCanonicalBase64url(jwk.x).byteLength !== 32) {
    throw new Error("X25519 public JWK x must be 32 bytes.");
  }
  return jwk;
}

export function parseApplicantPublicJwkB64url(
  value: string,
): ApplicantPublicJwk {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(decodeCanonicalBase64url(value)).toString("utf8"),
    );
  } catch (error) {
    if (error instanceof z.ZodError) throw error;
    throw new Error("Invalid applicant public JWK environment value.");
  }
  return parsePublicX25519Jwk(parsed);
}

export async function assertApplicantJweContext(
  context: ApplicantJweContext,
): Promise<ApplicantPublicJwk> {
  const publicJwk = parseApplicantPublicJwkB64url(context.publicJwkB64url);
  const thumbprint = await calculateJwkThumbprint(publicJwk);
  if (thumbprint !== context.keyId) {
    throw new Error(
      "Applicant encryption key ID must equal the public JWK thumbprint.",
    );
  }
  return publicJwk;
}

export async function encryptApplicantPayload(
  payload: ApplicantPayloadV2,
  context: ApplicantJweContext,
): Promise<string> {
  const publicJwk = await assertApplicantJweContext(context);
  const publicKey = await importJWK(publicJwk, APPLICANT_JWE_ALG);
  return new CompactEncrypt(
    new TextEncoder().encode(
      JSON.stringify(applicantPayloadV2Schema.parse(payload)),
    ),
  )
    .setProtectedHeader({
      alg: APPLICANT_JWE_ALG,
      enc: APPLICANT_JWE_ENC,
      kid: context.keyId,
      typ: APPLICANT_JWE_TYP,
    })
    .encrypt(publicKey);
}

export function parseApplicantJweProtectedHeader(
  compactJwe: string,
  expectedKeyId: string,
): ParsedApplicantJweHeader {
  const header = decodeProtectedHeader(compactJwe);
  const parsed = z
    .object({
      alg: z.literal(APPLICANT_JWE_ALG),
      enc: z.literal(APPLICANT_JWE_ENC),
      kid: z.literal(expectedKeyId),
      typ: z.literal(APPLICANT_JWE_TYP),
      epk: z.unknown(),
    })
    .strict()
    .parse(header);

  return {
    alg: parsed.alg,
    enc: parsed.enc,
    kid: parsed.kid,
    typ: parsed.typ,
    epk: parsePublicX25519Jwk(publicEphemeralX25519JwkSchema.parse(parsed.epk)),
  };
}

export function isCompactJwe(value: string): boolean {
  return value.split(".").length === 5;
}
