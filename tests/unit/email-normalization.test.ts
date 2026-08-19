import { describe, expect, it } from "vitest";
import { normalizeEmail } from "@/lib/normalization/email";

describe("normalizeEmail", () => {
  it("trims whitespace and lowercases the value", () => {
    expect(normalizeEmail("  John.Doe@Example.COM  ")).toBe(
      "john.doe@example.com",
    );
  });
});
