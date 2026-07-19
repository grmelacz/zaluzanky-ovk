import { describe, expect, it } from "vitest";
import {
  openApplicantPayload,
  sealApplicantPayload,
  type ApplicantEncryptionContext,
} from "@/server/crypto/applicant-payload";

const context: ApplicantEncryptionContext = {
  keyHex: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  keyId: "test-k1",
  version: 1,
};

describe("applicant payload encryption", () => {
  it("round-trips applicant data", () => {
    const envelope = sealApplicantPayload(
      {
        firstName: "Eva",
        lastName: "Novakova",
      },
      context,
    );

    expect(openApplicantPayload<{ firstName: string; lastName: string }>(envelope, context)).toEqual(
      {
        firstName: "Eva",
        lastName: "Novakova",
      },
    );
  });
});
