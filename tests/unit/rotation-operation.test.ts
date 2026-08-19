import { describe, expect, it } from "vitest";
import {
  applicantRotationRequestFilename,
  applicantRotationRequestSchema,
  applicantRotationResultFilename,
  applicantRotationResultSchema,
  createRotationNonce,
  createRotationNonceCommitment,
  expiresAtForRotation,
  fingerprintApplicantRotationRecord,
  matchesRotationNonceCommitment,
  rotationSnapshotSchema,
  lookupRotationRequestSchema,
  lookupRotationResultSchema,
  parseLookupRotationKey,
} from "@/server/admin/rotation-operation";

describe("rotation operation primitives", () => {
  it("creates a canonical nonce with a constant-time-verifiable commitment", () => {
    const nonce = createRotationNonce();
    const commitment = createRotationNonceCommitment(nonce);
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(matchesRotationNonceCommitment(nonce, commitment)).toBe(true);
    expect(
      matchesRotationNonceCommitment(createRotationNonce(), commitment),
    ).toBe(false);
  });

  it("requires a sorted, duplicate-free snapshot and a precise 24-hour expiry", () => {
    expect(() =>
      rotationSnapshotSchema.parse([
        { applicationId: "b", fingerprint: "a".repeat(64) },
        { applicationId: "a", fingerprint: "b".repeat(64) },
      ]),
    ).toThrow();
    expect(
      expiresAtForRotation(new Date("2026-08-14T00:00:00.000Z")).toISOString(),
    ).toBe("2026-08-15T00:00:00.000Z");
  });

  it("freezes strict applicant request and result contracts", () => {
    const nonce = createRotationNonce();
    const metadata = {
      schemaVersion: 1 as const,
      operationId: "cme8s50j90000j878achqa7ms",
      kind: "APPLICANT_JWE" as const,
      electionId: "election-1",
      createdAt: "2026-08-14T00:00:00.000Z",
      expiresAt: "2026-08-15T00:00:00.000Z",
      nonce,
      sourceEncryptionKeyId: "old-key",
      targetEncryptionKeyId: "new-key",
      recordCount: 1,
    };
    expect(
      applicantRotationRequestSchema.parse({
        ...metadata,
        records: [
          {
            applicationId: "application-1",
            precinctId: "precinct-1",
            pollingPlaceId: "place-1",
            encryptionKeyId: "old-key",
            jwe: "a.b.c.d.e",
            fingerprint: "a".repeat(64),
          },
        ],
      }).kind,
    ).toBe("APPLICANT_JWE");
    expect(
      applicantRotationResultSchema.parse({
        ...metadata,
        records: [{ applicationId: "application-1", jwe: "a.b.c.d.e" }],
      }).kind,
    ).toBe("APPLICANT_JWE");
    expect(() =>
      applicantRotationResultSchema.parse({
        ...metadata,
        unexpected: true,
        records: [{ applicationId: "application-1", jwe: "a.b.c.d.e" }],
      }),
    ).toThrow();
    expect(() =>
      applicantRotationResultSchema.parse({
        ...metadata,
        records: [
          { applicationId: "application-2", jwe: "a.b.c.d.e" },
          { applicationId: "application-1", jwe: "a.b.c.d.e" },
        ],
        recordCount: 2,
      }),
    ).toThrow();
  });

  it("uses deterministic PII-free persisted fingerprints and safe filenames", () => {
    const record = {
      id: "application-1",
      encryptedPayload: "opaque-jwe",
      encryptionVersion: 2,
      encryptionKeyId: "key-1",
      electionId: "election-1",
      precinctId: "precinct-1",
      pollingPlaceId: "place-1",
      status: "ACTIVE" as const,
    };
    expect(fingerprintApplicantRotationRecord(record)).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(fingerprintApplicantRotationRecord(record)).toBe(
      fingerprintApplicantRotationRecord(record),
    );
    expect(
      fingerprintApplicantRotationRecord({ ...record, status: "RELEASED" }),
    ).not.toBe(fingerprintApplicantRotationRecord(record));
    expect(applicantRotationRequestFilename("cme8s50j90000j878achqa7ms")).toBe(
      "ovk-applicant-key-rotation-cme8s50j90000j878achqa7ms.request.json",
    );
    expect(applicantRotationResultFilename("cme8s50j90000j878achqa7ms")).toBe(
      "ovk-applicant-key-rotation-cme8s50j90000j878achqa7ms.result.json",
    );
    expect(() => applicantRotationRequestFilename("../unsafe")).toThrow();
  });

  it("freezes lookup rotation to encrypted request records and canonical 32-byte keys", () => {
    const nonce = createRotationNonce();
    const metadata = {
      schemaVersion: 1 as const,
      operationId: "cme8s50j90000j878achqa7ms",
      kind: "LOOKUP_HMAC" as const,
      electionId: "election-1",
      createdAt: "2026-08-14T00:00:00.000Z",
      expiresAt: "2026-08-15T00:00:00.000Z",
      nonce,
      sourceLookupHashVersion: 1,
      targetLookupHashVersion: 2,
      recordCount: 1,
    };
    expect(
      lookupRotationRequestSchema.parse({
        ...metadata,
        records: [
          {
            applicationId: "application-1",
            precinctId: "precinct-1",
            pollingPlaceId: "place-1",
            encryptionKeyId: "key-1",
            jwe: "a.b.c.d.e",
            fingerprint: "a".repeat(64),
          },
        ],
      }).records[0],
    ).not.toHaveProperty("emailHash");
    expect(
      lookupRotationResultSchema.parse({
        ...metadata,
        records: [
          {
            applicationId: "application-1",
            emailHash: "a".repeat(64),
            phoneHash: "b".repeat(64),
          },
        ],
      }).kind,
    ).toBe("LOOKUP_HMAC");
    expect(parseLookupRotationKey("A".repeat(43))).toHaveLength(32);
    expect(() => parseLookupRotationKey("A".repeat(44))).toThrow();
  });
});
