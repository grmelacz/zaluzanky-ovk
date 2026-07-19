import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/lib/normalization/phone";

describe("normalizePhone", () => {
  it("normalizes an international phone number", () => {
    expect(normalizePhone(" +420 777 888 999 ")).toBe("+420777888999");
  });

  it("converts 00 prefix to +", () => {
    expect(normalizePhone("00420 777 888 999")).toBe("+420777888999");
  });
});
