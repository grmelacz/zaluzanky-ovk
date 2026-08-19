import { describe, expect, it } from "vitest";
import {
  createLookupV3Hash,
  parseLookupHmacKey,
} from "@/server/crypto/lookup-hash";

describe("Phase 9.8 lookup HMAC contract", () => {
  const key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

  it("matches a fixed SHA-256 HMAC vector over normalized UTF-8 input", () => {
    expect(createLookupV3Hash("email", "alice@example.com", key)).toBe(
      "4b3d4a0e499b05ef343b70554bc56c93f7d7054b431e40eb48383abb5e7cb13c",
    );
    expect(createLookupV3Hash("phone", "+420777888999", key)).toBe(
      "6b956064412ce1d38e2519ba6e3faab6f70e3e0df1609aa95a34b5f68c8de4dd",
    );
  });

  it("accepts only canonical unpadded base64url 32-byte keys", () => {
    expect(parseLookupHmacKey(key)).toHaveLength(32);
    expect(() => parseLookupHmacKey(`${key}=`)).toThrow();
    expect(() => parseLookupHmacKey("a".repeat(43))).toThrow();
  });
});
