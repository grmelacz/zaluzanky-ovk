import { randomUUID } from "node:crypto";
import { processAvailableEmailOutbox } from "@/server/email/outbox";
import { checkWorkerDatabaseHealth } from "@/worker/health";

const POLL_INTERVAL_MS = 5_000;

export async function runWorker(
  options: { signal?: AbortSignal; pollIntervalMs?: number } = {},
) {
  const workerId = randomUUID();
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;

  while (!options.signal?.aborted) {
    const result = await processAvailableEmailOutbox({ workerId });
    if (
      result.sent ||
      result.retried ||
      result.deadLettered ||
      result.recovered
    ) {
      console.info("OVK email outbox batch processed.", result);
      continue;
    }
    await waitForPoll(options.signal, pollIntervalMs);
  }
}

function waitForPoll(
  signal: AbortSignal | undefined,
  milliseconds: number,
): Promise<void> {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, milliseconds);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timeout);
        resolve();
      },
      { once: true },
    );
  });
}

export function isWorkerHealthCheckCommand(args: readonly string[]): boolean {
  return args.includes("--healthcheck");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void (async () => {
    if (isWorkerHealthCheckCommand(process.argv.slice(2))) {
      if (!(await checkWorkerDatabaseHealth())) {
        console.error("OVK worker health check failed.");
        process.exitCode = 1;
      }
      return;
    }

    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    process.once("SIGTERM", () => controller.abort());
    await runWorker({ signal: controller.signal });
  })().catch(() => {
    console.error("OVK email worker stopped unexpectedly.");
    process.exitCode = 1;
  });
}
