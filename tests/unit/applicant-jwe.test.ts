import { compactDecrypt, exportJWK, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import {
  APPLICANT_JWE_VERSION,
  assertApplicantJweContext,
  encryptApplicantPayload,
  parseApplicantJweProtectedHeader,
} from "@/server/crypto/applicant-jwe";

async function createContext() {
  const keys = await generateKeyPair("ECDH-ES+A256KW", { crv: "X25519" });
  const publicJwk = await exportJWK(keys.publicKey);
  const keyId = await (await import("jose")).calculateJwkThumbprint(publicJwk);
  return {
    keys,
    keyId,
    publicJwkB64url: Buffer.from(JSON.stringify(publicJwk)).toString(
      "base64url",
    ),
  };
}

describe("applicant JWE", () => {
  it("encrypts the strict v2 payload with the locked compact-JWE header", async () => {
    const context = await createContext();
    const compactJwe = await encryptApplicantPayload(
      {
        schemaVersion: APPLICANT_JWE_VERSION,
        firstName: "Ada",
        lastName: "Lovelace",
        dateOfBirth: "1815-12-10",
        residenceAddress: "Testovací 1",
        phoneE164: "+420777123456",
        email: "ada@example.test",
        precinctId: "precinct-1",
        pollingPlaceId: "place-1",
        gdprConsent: true,
      },
      context,
    );

    expect(
      parseApplicantJweProtectedHeader(compactJwe, context.keyId),
    ).toMatchObject({
      alg: "ECDH-ES+A256KW",
      enc: "A256GCM",
      kid: context.keyId,
      typ: "ovk-applicant+jwe",
      epk: { kty: "OKP", crv: "X25519" },
    });

    const decrypted = await compactDecrypt(compactJwe, context.keys.privateKey);
    expect(
      JSON.parse(new TextDecoder().decode(decrypted.plaintext)),
    ).toMatchObject({
      schemaVersion: 2,
      phoneE164: "+420777123456",
    });
  });

  it("rejects a key ID which is not the public JWK thumbprint", async () => {
    const context = await createContext();
    await expect(
      assertApplicantJweContext({ ...context, keyId: "wrong" }),
    ).rejects.toThrow("thumbprint");
  });

  it("rejects private or malformed environment JWK values", async () => {
    const context = await createContext();
    const publicJwk = JSON.parse(
      Buffer.from(context.publicJwkB64url, "base64url").toString("utf8"),
    );
    const privateJwk = { ...publicJwk, d: "not-a-private-key" };
    await expect(
      assertApplicantJweContext({
        keyId: context.keyId,
        publicJwkB64url: Buffer.from(JSON.stringify(privateJwk)).toString(
          "base64url",
        ),
      }),
    ).rejects.toThrow();
    await expect(
      assertApplicantJweContext({
        keyId: context.keyId,
        publicJwkB64url: Buffer.from(
          JSON.stringify({ kty: "OKP", crv: "X25519", x: "a" }),
        ).toString("base64url"),
      }),
    ).rejects.toThrow();
  });
});
