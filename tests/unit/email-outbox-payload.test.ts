import { describe, expect, it } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
  emailOutboxPayloadSchema,
} from "@/server/email/outbox-payload";

const location = { municipalPartName: "Brno-Žabovřesky", precinctNumber: "12", pollingPlaceName: "ZŠ", pollingPlaceAddress: "Park 1" };
const release = { schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION, kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY, location };

describe("v3 outbox payloads", () => {
  it("accepts only exact minimized release shape", () => {
    expect(emailOutboxPayloadSchema.parse(release)).toEqual(release);
    expect(emailOutboxPayloadSchema.safeParse({ ...release, applicationId: "cmsecret" }).success).toBe(false);
  });
  it("requires complete location and keeps payload schema separate from envelope version", () => {
    expect(emailOutboxPayloadSchema.safeParse({ ...release, location: { ...location, precinctNumber: "" } }).success).toBe(false);
    expect(emailOutboxPayloadSchema.safeParse({ ...release, schemaVersion: 1 }).success).toBe(false);
  });
});
