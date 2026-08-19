import { describe, expect, it } from "vitest";
import {
  createLookupDigest,
  lookupDigestSchema,
  normalizeLookupValue,
} from "@/lib/crypto/lookup-digest";

describe("admin exact lookup digest", () => {
  it("normalizes values and uses the versioned, kind-separated SHA-256 input", async () => {
    expect(normalizeLookupValue("email", " Alice@Example.COM ")).toBe(
      "alice@example.com",
    );
    expect(normalizeLookupValue("phone", "+420 777 123 456")).toBe(
      "+420777123456",
    );
    await expect(
      createLookupDigest("email", "alice@example.com"),
    ).resolves.toBe(
      "6c309e71a5daf91172dc4e94536cedf0324660986308aae1c90c7e71550313e9",
    );
    await expect(
      createLookupDigest("email", "alice@example.com"),
    ).resolves.not.toBe(await createLookupDigest("phone", "+420777123456"));
  });

  it("accepts only canonical lower-case SHA-256 digests", () => {
    expect(lookupDigestSchema.safeParse("a".repeat(64)).success).toBe(true);
    expect(lookupDigestSchema.safeParse("A".repeat(64)).success).toBe(false);
    expect(lookupDigestSchema.safeParse("a".repeat(63)).success).toBe(false);
  });
});
