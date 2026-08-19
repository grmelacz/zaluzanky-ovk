import { describe, expect, it, vi } from "vitest";
import { runWorker, shutdownWorker } from "@/worker";

describe("email worker lifecycle", () => {
  it("lets an in-flight send settle before closing the SMTP pool and Prisma", async () => {
    const controller = new AbortController();
    let finishBatch: (() => void) | undefined;
    const batch = new Promise<void>((resolve) => {
      finishBatch = resolve;
    });
    const close = vi.fn().mockResolvedValue(undefined);
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const run = runWorker({
      signal: controller.signal,
      pollIntervalMs: 1,
      dependencies: {
        transporter: { sendMail: vi.fn(), close },
        disconnect,
        processBatch: vi.fn().mockImplementation(async () => {
          await batch;
          return { recovered: 0, sent: 1, retried: 0, deadLettered: 0 };
        }),
        log: vi.fn(),
      },
    });
    await Promise.resolve();
    controller.abort();
    finishBatch?.();

    await expect(
      shutdownWorker(run, {
        transporter: { sendMail: vi.fn(), close },
        disconnect,
      }),
    ).resolves.toBe(0);
    expect(close).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("returns a sanitized non-zero result after the shutdown deadline", async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const log = vi.fn();

    await expect(
      shutdownWorker(new Promise(() => undefined), {
        transporter: { sendMail: vi.fn(), close },
        disconnect,
        log,
        shutdownTimeoutMs: 1,
      }),
    ).resolves.toBe(1);
    expect(log).toHaveBeenCalledWith({
      event: "email_worker_shutdown_timeout",
      code: "SHUTDOWN_TIMEOUT",
    });
    expect(close).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
