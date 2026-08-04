import { describe, expect, it } from "vitest";
import { classifyWorkerOperationalState } from "@/server/email/operations";
import { classifyEmailDeliveryFailure } from "@/server/email/outbox";
const now = new Date("2026-08-04T12:00:00Z");
describe("email outbox operational state", () => {
  it("orders failed, degraded, and healthy boundaries deterministically", () => {
    expect(
      classifyWorkerOperationalState({
        databaseReachable: false,
        dueCount: 0,
        oldestDuePendingAt: null,
        staleProcessingCount: 0,
        now,
      }),
    ).toBe("failed");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 25,
        oldestDuePendingAt: null,
        staleProcessingCount: 0,
        now,
      }),
    ).toBe("degraded");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 24,
        oldestDuePendingAt: new Date(now.getTime() - 60 * 60_000),
        staleProcessingCount: 0,
        now,
      }),
    ).toBe("degraded");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 0,
        oldestDuePendingAt: null,
        staleProcessingCount: 1,
        now,
      }),
    ).toBe("degraded");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 0,
        oldestDuePendingAt: new Date(now.getTime() - 10 * 60_000),
        staleProcessingCount: 0,
        now,
      }),
    ).toBe("healthy");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 0,
        oldestDuePendingAt: new Date(now.getTime() - 10 * 60_000 - 1),
        staleProcessingCount: 0,
        now,
      }),
    ).toBe("degraded");
    expect(
      classifyWorkerOperationalState({
        databaseReachable: true,
        dueCount: 25,
        oldestDuePendingAt: new Date(now.getTime() - 60 * 60_000 - 1),
        staleProcessingCount: 1,
        now,
      }),
    ).toBe("failed");
  });
});

describe("email delivery failure classification", () => {
  it.each([
    [{ code: "ETIMEDOUT" }, { kind: "retryable", code: "ETIMEDOUT" }],
    [{ message: "SMTP throttled" }, { kind: "retryable", code: "UNKNOWN" }],
    [{ responseCode: 429 }, { kind: "retryable", code: "SMTP_429" }],
    [{ code: "EAUTH" }, { kind: "terminal", code: "EAUTH" }],
    [{ code: "EENVELOPE" }, { kind: "terminal", code: "EENVELOPE" }],
    [{ responseCode: 550 }, { kind: "terminal", code: "SMTP_550" }],
  ])("classifies %# without exposing transport details", (error, expected) => {
    expect(classifyEmailDeliveryFailure(error)).toEqual(expected);
  });
});
