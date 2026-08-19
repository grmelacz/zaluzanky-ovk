import { describe, expect, it } from "vitest";
import {
  applicantBundleFilename,
  applicantBundleSchema,
} from "@/server/admin/applicant-bundle";

const application = {
  applicationId: "app-1",
  createdAt: "2026-08-11T12:00:00.000Z",
  precinctId: "precinct-1",
  pollingPlaceId: "place-1",
  precinctNumber: "1",
  pollingPlaceName: "ZŠ",
  pollingPlaceAddress: "Park 1",
  municipalPartName: "Brno-střed",
  encryptionKeyId: "key-1",
  jwe: "a.b.c.d.e",
};

describe("applicant bundle contract", () => {
  it("accepts the exact ordered v2 shape and produces the fixed filename", () => {
    expect(
      applicantBundleSchema.parse({
        schemaVersion: 2,
        election: { id: "election-1", name: "Volby", year: 2026 },
        exportedAt: "2026-08-11T12:00:00.000Z",
        recordCount: 1,
        keyIds: ["key-1"],
        applications: [application],
      }),
    ).toMatchObject({ recordCount: 1 });
    expect(applicantBundleFilename(new Date("2026-08-11T12:00:00Z"))).toBe(
      "ovk-prihlasky-2026-08-11.ovkbundle.json",
    );
  });

  it("rejects unknown fields, mismatched counts, unsorted records, and mismatched key IDs", () => {
    const base = {
      schemaVersion: 2,
      election: { id: "election-1", name: "Volby", year: 2026 },
      exportedAt: "2026-08-11T12:00:00.000Z",
      recordCount: 1,
      keyIds: ["key-1"],
      applications: [application],
    };
    expect(() =>
      applicantBundleSchema.parse({ ...base, extra: true }),
    ).toThrow();
    expect(() =>
      applicantBundleSchema.parse({ ...base, recordCount: 2 }),
    ).toThrow();
    expect(() =>
      applicantBundleSchema.parse({ ...base, keyIds: [] }),
    ).toThrow();
    expect(() =>
      applicantBundleSchema.parse({
        ...base,
        applications: [application, { ...application, applicationId: "app-0" }],
        recordCount: 2,
      }),
    ).toThrow();
  });
});
