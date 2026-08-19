import { describe, expect, it } from "vitest";
import { parseStrictRotationJson } from "@/server/admin/rotation-http";

describe("strict rotation JSON parser", () => {
  it("accepts a complete JSON document with unique nested keys", () => {
    expect(
      parseStrictRotationJson(
        '{"record":{"id":"one"},"records":[{"id":"two"}]}',
      ),
    ).toEqual({ record: { id: "one" }, records: [{ id: "two" }] });
  });

  it("rejects duplicate object keys and trailing content", () => {
    expect(() => parseStrictRotationJson('{"id":"one","id":"two"}')).toThrow(
      "duplicate_json_key",
    );
    expect(() =>
      parseStrictRotationJson('{"record":{"id":"one","id":"two"}}'),
    ).toThrow("duplicate_json_key");
    expect(() => parseStrictRotationJson('{"id":"one"} trailing')).toThrow(
      "invalid_json",
    );
  });
});
