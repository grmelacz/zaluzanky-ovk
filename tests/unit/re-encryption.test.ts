import { describe, expect, it } from "vitest";
import { openJsonPayload, sealJsonPayload } from "@/server/crypto/envelope";
import { reEncryptJsonEnvelope } from "@/server/crypto/re-encryption";

describe("maintenance re-encryption", () => {
  it("validates old key metadata and preserves the payload under the new key", () => {
    const oldContext = { keyHex: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", keyId: "old-k1", version: 1 };
    const newContext = { keyHex: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789", keyId: "new-k2", version: 1 };
    const original = sealJsonPayload({ email: "applicant@example.com", name: "Eva" }, oldContext);
    const rotated = reEncryptJsonEnvelope(original, oldContext, newContext);
    expect(rotated.keyId).toBe("new-k2");
    expect(openJsonPayload(rotated, newContext)).toEqual({ email: "applicant@example.com", name: "Eva" });
    expect(() => reEncryptJsonEnvelope(original, newContext, oldContext)).toThrow();
  });
});
