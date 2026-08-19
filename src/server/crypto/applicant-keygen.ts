import { randomBytes } from "node:crypto";
import { link, open, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  CompactEncrypt,
  calculateJwkThumbprint,
  compactDecrypt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  type JWK,
} from "jose";
import { z } from "zod";

export const PRIVATE_KEY_JWE_ALG = "PBES2-HS512+A256KW" as const;
export const PRIVATE_KEY_JWE_ENC = "A256GCM" as const;
export const PRIVATE_KEY_JWE_TYP = "ovk-applicant-private+jwe" as const;
export const PRIVATE_KEY_PBKDF2_ITERATIONS = 220_000 as const;

const privateJwkSchema = z
  .object({
    kty: z.literal("OKP"),
    crv: z.literal("X25519"),
    x: z.string().min(1),
    d: z.string().min(1),
  })
  .strict();

export type ApplicantPrivateJwk = z.infer<typeof privateJwkSchema>;

function assertCanonical32ByteBase64url(value: string, field: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`Invalid ${field}.`);
  const bytes = Buffer.from(value, "base64url");
  if (bytes.byteLength !== 32 || bytes.toString("base64url") !== value) {
    throw new Error(`Invalid ${field}.`);
  }
}

export function parseApplicantPrivateJwk(value: unknown): ApplicantPrivateJwk {
  const jwk = privateJwkSchema.parse(value);
  assertCanonical32ByteBase64url(jwk.x, "private JWK x");
  assertCanonical32ByteBase64url(jwk.d, "private JWK d");
  return jwk;
}

export async function generateApplicantKeyMaterial(): Promise<{
  keyId: string;
  publicJwk: Pick<JWK, "kty" | "crv" | "x">;
  privateJwk: ApplicantPrivateJwk;
}> {
  const keys = await generateKeyPair("ECDH-ES+A256KW", {
    crv: "X25519",
    extractable: true,
  });
  const publicJwk = await exportJWK(keys.publicKey);
  if (
    publicJwk.kty !== "OKP" ||
    publicJwk.crv !== "X25519" ||
    typeof publicJwk.x !== "string"
  ) {
    throw new Error("Generated an invalid X25519 public JWK.");
  }
  const privateJwk = parseApplicantPrivateJwk(await exportJWK(keys.privateKey));
  const keyId = await calculateJwkThumbprint(publicJwk);
  return {
    keyId,
    publicJwk: { kty: "OKP", crv: "X25519", x: publicJwk.x },
    privateJwk,
  };
}

export async function encryptApplicantPrivateJwk(
  privateJwk: ApplicantPrivateJwk,
  passphrase: string,
  keyId: string,
): Promise<string> {
  const parsed = parseApplicantPrivateJwk(privateJwk);
  if ([...passphrase].length < 8 || [...passphrase].length > 1024) {
    throw new Error("Passphrase must contain 8 to 1024 Unicode characters.");
  }
  const thumbprint = await calculateJwkThumbprint({
    kty: parsed.kty,
    crv: parsed.crv,
    x: parsed.x,
  });
  if (thumbprint !== keyId)
    throw new Error("Private key does not match key ID.");

  return new CompactEncrypt(new TextEncoder().encode(JSON.stringify(parsed)))
    .setProtectedHeader({
      alg: PRIVATE_KEY_JWE_ALG,
      enc: PRIVATE_KEY_JWE_ENC,
      kid: keyId,
      typ: PRIVATE_KEY_JWE_TYP,
    })
    .setKeyManagementParameters({
      p2c: PRIVATE_KEY_PBKDF2_ITERATIONS,
      p2s: randomBytes(16),
    })
    .encrypt(new TextEncoder().encode(passphrase));
}

export async function decryptApplicantPrivateJwk(
  compactJwe: string,
  passphrase: string,
  expectedKeyId: string,
): Promise<ApplicantPrivateJwk> {
  const header = z
    .object({
      alg: z.literal(PRIVATE_KEY_JWE_ALG),
      enc: z.literal(PRIVATE_KEY_JWE_ENC),
      kid: z.literal(expectedKeyId),
      typ: z.literal(PRIVATE_KEY_JWE_TYP),
      p2c: z.literal(PRIVATE_KEY_PBKDF2_ITERATIONS),
      p2s: z.string().min(1),
    })
    .strict()
    .parse(decodeProtectedHeader(compactJwe));
  const p2s = Buffer.from(header.p2s, "base64url");
  if (p2s.byteLength === 0 || p2s.toString("base64url") !== header.p2s) {
    throw new Error("Invalid private-key PBES2 salt.");
  }
  const decrypted = await compactDecrypt(
    compactJwe,
    new TextEncoder().encode(passphrase),
    {
      maxPBES2Count: PRIVATE_KEY_PBKDF2_ITERATIONS,
      keyManagementAlgorithms: [PRIVATE_KEY_JWE_ALG],
      contentEncryptionAlgorithms: [PRIVATE_KEY_JWE_ENC],
    },
  );
  const privateJwk = parseApplicantPrivateJwk(
    JSON.parse(new TextDecoder().decode(decrypted.plaintext)),
  );
  const thumbprint = await calculateJwkThumbprint({
    kty: privateJwk.kty,
    crv: privateJwk.crv,
    x: privateJwk.x,
  });
  if (thumbprint !== expectedKeyId)
    throw new Error("Private key does not match key ID.");
  return privateJwk;
}

export async function writeNewPrivateKeyFile(
  outputPath: string,
  compactJwe: string,
): Promise<void> {
  const temporaryPath = join(
    dirname(outputPath),
    `.${randomBytes(16).toString("hex")}.tmp`,
  );
  let temporaryCreated = false;
  try {
    const handle = await open(temporaryPath, "wx", 0o600);
    temporaryCreated = true;
    await handle.writeFile(`${compactJwe}\n`, { encoding: "utf8" });
    await handle.sync();
    await handle.close();
    await link(temporaryPath, outputPath);
    await rm(temporaryPath);
  } catch (error) {
    if (temporaryCreated) await rm(temporaryPath, { force: true });
    throw error;
  }
}

export function assertPathOutsideDirectory(
  outputPath: string,
  directory: string,
): void {
  const relativeOutputPath = relative(resolve(directory), resolve(outputPath));
  if (
    relativeOutputPath === "" ||
    (!relativeOutputPath.startsWith(
      `..${process.platform === "win32" ? "\\" : "/"}`,
    ) &&
      relativeOutputPath !== ".." &&
      !isAbsolute(relativeOutputPath))
  ) {
    throw new Error("Private key output must be outside the repository.");
  }
}

export function publicJwkEnvironmentValue(
  publicJwk: Pick<JWK, "kty" | "crv" | "x">,
): string {
  return Buffer.from(JSON.stringify(publicJwk)).toString("base64url");
}
