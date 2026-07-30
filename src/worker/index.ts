import { randomUUID } from "node:crypto";
import { processAvailableEmailOutbox } from "@/server/email/outbox";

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

if (import.meta.url === `file://${process.argv[1]}`) {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  void runWorker({ signal: controller.signal });
}
