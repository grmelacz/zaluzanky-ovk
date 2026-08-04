import { describe, expect, it } from "vitest";
import { parseDeadLetterRequeueId } from "@/server/email/requeue-command";

describe("dead-letter requeue command", () => {
  it("accepts exactly one outbox ID", () => {
    expect(parseDeadLetterRequeueId(["cmexample0000000000000001"])).toBe(
      "cmexample0000000000000001",
    );
  });

  it("has no list, wildcard, status-wide, or bulk mode", () => {
    expect(parseDeadLetterRequeueId([])).toBeNull();
    expect(parseDeadLetterRequeueId(["*"])).toBeNull();
    expect(parseDeadLetterRequeueId(["DEAD_LETTER"])).toBeNull();
    expect(
      parseDeadLetterRequeueId([
        "cmexample0000000000000001",
        "cmexample0000000000000002",
      ]),
    ).toBeNull();
  });
});
