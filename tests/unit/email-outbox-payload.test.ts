import { describe, expect, it } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
  emailOutboxPayloadSchema,
} from "@/server/email/outbox-payload";

const location = {
  municipalPartName: "Brno-Žabovřesky",
  precinctNumber: "12",
  pollingPlaceName: "ZŠ",
  pollingPlaceAddress: "Park 1",
};
const release = {
  schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
  kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  applicationId: "cmf9amrmw000008l4d4u6xqkq",
  to: "admin@example.com",
  location,
};

describe("v3 outbox payloads", () => {
  it("accepts only exact minimized release shape", () => {
    expect(emailOutboxPayloadSchema.parse(release)).toEqual(release);
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...release,
        applicationId: "not-a-cuid",
      }).success,
    ).toBe(false);
  });
  it("requires complete location and keeps payload schema separate from envelope version", () => {
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...release,
        location: { ...location, precinctNumber: "" },
      }).success,
    ).toBe(false);
    expect(
      emailOutboxPayloadSchema.safeParse({ ...release, to: "not-an-email" })
        .success,
    ).toBe(false);
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...release,
        schemaVersion: 3,
        applicationId: undefined,
      }).success,
    ).toBe(true);
    expect(
      emailOutboxPayloadSchema.safeParse({
        ...release,
        applicationId: undefined,
      }).success,
    ).toBe(false);
  });
});
