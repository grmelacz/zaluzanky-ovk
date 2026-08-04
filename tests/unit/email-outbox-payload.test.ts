import { describe, expect, it } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  emailOutboxPayloadSchema,
} from "@/server/email/outbox-payload";

const releasePayload = {
  kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  applicationId: "cmexample0000000000000001",
  electionId: "cmexample0000000000000002",
  precinctId: "cmexample0000000000000003",
  releasedAt: "2026-08-04T12:00:00.000Z",
  releasedByAdminId: "cmexample0000000000000004",
};

describe("release outbox payload", () => {
  it("allows only the required metadata fields", () => {
    expect(emailOutboxPayloadSchema.parse(releasePayload)).toEqual(releasePayload);
    expect(Object.keys(releasePayload).sort()).toEqual([
      "applicationId",
      "electionId",
      "kind",
      "precinctId",
      "releasedAt",
      "releasedByAdminId",
    ]);
  });

  it("rejects malformed release metadata", () => {
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...releasePayload,
        releasedAt: "not-a-date",
      }).success,
    ).toBe(false);
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...releasePayload,
        releaseReason: "Applicant PII must never be in this payload.",
      }).success,
    ).toBe(false);
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...releasePayload,
        kind: "unknown-template",
      }).success,
    ).toBe(false);
  });
});
