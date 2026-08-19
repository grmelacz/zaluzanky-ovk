import { describe, expect, it } from "vitest";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import {
  generateApplicantKeyMaterial,
  publicJwkEnvironmentValue,
} from "@/server/crypto/applicant-keygen";
import { verifyPhase97ApplicantRecords } from "@/server/crypto/applicant-verification";

async function fixture() {
  const material = await generateApplicantKeyMaterial();
  const jwe = await encryptApplicantPayload(
    {
      schemaVersion: 2,
      firstName: "Ada",
      lastName: "Lovelace",
      dateOfBirth: "1815-12-10",
      residenceAddress: "Synthetic 1",
      phoneE164: "+420777123456",
      email: "ada@example.test",
      precinctId: "precinct-1",
      pollingPlaceId: "place-1",
      gdprConsent: true,
    },
    {
      keyId: material.keyId,
      publicJwkB64url: publicJwkEnvironmentValue(material.publicJwk),
    },
  );
  return {
    material,
    application: {
      applicationId: "application-1",
      electionId: "election-1",
      precinctId: "precinct-1",
      pollingPlaceId: "place-1",
      status: "ACTIVE" as const,
      encryptionKeyId: material.keyId,
      jwe,
    },
  };
}

describe("Phase 9.7 applicant verification", () => {
  it("proves every retained encrypted record decrypts and retains its associations", async () => {
    const { material, application } = await fixture();
    await expect(
      verifyPhase97ApplicantRecords({
        expectedKeyId: material.keyId,
        privateJwk: material.privateJwk,
        applications: [application],
      }),
    ).resolves.toMatchObject({ recordCount: 1, applications: [application] });
  });

  it("rejects an association mismatch or a non-matching private key", async () => {
    const { material, application } = await fixture();
    const other = await generateApplicantKeyMaterial();
    await expect(
      verifyPhase97ApplicantRecords({
        expectedKeyId: material.keyId,
        privateJwk: material.privateJwk,
        applications: [{ ...application, pollingPlaceId: "other-place" }],
      }),
    ).rejects.toThrow("association");
    await expect(
      verifyPhase97ApplicantRecords({
        expectedKeyId: material.keyId,
        privateJwk: other.privateJwk,
        applications: [application],
      }),
    ).rejects.toThrow();
  });
});
