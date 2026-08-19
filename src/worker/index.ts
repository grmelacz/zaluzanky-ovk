import { randomUUID } from "node:crypto";
import {
  processAvailableEmailOutbox,
  type EmailOutboxLog,
  type EmailTransport,
} from "@/server/email/outbox";
import { getEmailTransporter } from "@/server/email/transporter";
import { getPrismaClient } from "@/server/db/client";
import { checkWorkerDatabaseHealth } from "@/worker/health";
const POLL_INTERVAL_MS = 5_000;
export const WORKER_SHUTDOWN_TIMEOUT_MS = 30_000;
export interface WorkerDependencies {
  processBatch?: typeof processAvailableEmailOutbox;
  transporter?: EmailTransport;
  disconnect?: () => Promise<void>;
  log?: WorkerLog;
}

type WorkerLog = (
  event: EmailOutboxBatchLog | Parameters<EmailOutboxLog>[0],
) => void;

interface EmailOutboxBatchLog {
  event: "email_outbox_batch" | "email_worker_shutdown_timeout";
  workerId?: string;
  sent?: number;
  retried?: number;
  deadLettered?: number;
  recovered?: number;
  code?: "SHUTDOWN_TIMEOUT";
}
export async function runWorker(
  options: {
    signal?: AbortSignal;
    pollIntervalMs?: number;
    dependencies?: WorkerDependencies;
  } = {},
) {
  const workerId = randomUUID();
  const processBatch =
    options.dependencies?.processBatch ?? processAvailableEmailOutbox;
  const log = options.dependencies?.log ?? logWorkerEvent;
  while (!options.signal?.aborted) {
    const result = await processBatch({
      workerId,
      log: log as EmailOutboxLog,
      ...(options.dependencies?.transporter
        ? { transporter: options.dependencies.transporter }
        : {}),
    });
    if (
      result.sent ||
      result.retried ||
      result.deadLettered ||
      result.recovered
    ) {
      log({ event: "email_outbox_batch", workerId, ...result });
      continue;
    }
    await waitForPoll(
      options.signal,
      options.pollIntervalMs ?? POLL_INTERVAL_MS,
    );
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
export async function shutdownWorker(
  run: Promise<void>,
  dependencies: WorkerDependencies & { shutdownTimeoutMs?: number } = {},
): Promise<number> {
  const close = dependencies.transporter?.close ?? (() => undefined);
  const disconnect =
    dependencies.disconnect ?? (() => getPrismaClient().$disconnect());
  let timedOut = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    run,
    new Promise<void>((resolve) => {
      timeout = setTimeout(() => {
        timedOut = true;
        resolve();
      }, dependencies.shutdownTimeoutMs ?? WORKER_SHUTDOWN_TIMEOUT_MS);
    }),
  ]);
  if (timeout) clearTimeout(timeout);
  await Promise.allSettled([Promise.resolve(close()), disconnect()]);
  if (timedOut) {
    (dependencies.log ?? logWorkerError)({
      event: "email_worker_shutdown_timeout",
      code: "SHUTDOWN_TIMEOUT",
    });
    return 1;
  }
  return 0;
}
export function isWorkerHealthCheckCommand(args: readonly string[]): boolean {
  return args.includes("--healthcheck");
}
if (import.meta.url === `file://${process.argv[1]}`) {
  void (async () => {
    if (isWorkerHealthCheckCommand(process.argv.slice(2))) {
      if (!(await checkWorkerDatabaseHealth())) process.exitCode = 1;
      return;
    }
    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    process.once("SIGTERM", () => controller.abort());
    const transporter = getEmailTransporter();
    const run = runWorker({
      signal: controller.signal,
      dependencies: { transporter },
    });
    const exitCode = await new Promise<number>((resolve) => {
      const onSignal = () =>
        void shutdownWorker(run, { transporter }).then(resolve);
      process.once("SIGINT", onSignal);
      process.once("SIGTERM", onSignal);
    });
    process.exitCode = exitCode;
  })().catch(() => {
    console.error(
      JSON.stringify({
        event: "email_worker_stopped",
        code: "WORKER_UNEXPECTED_ERROR",
      }),
    );
    process.exitCode = 1;
  });
}

function logWorkerEvent(
  event: EmailOutboxBatchLog | Parameters<EmailOutboxLog>[0],
) {
  console.info(JSON.stringify(event));
}

function logWorkerError(
  event: EmailOutboxBatchLog | Parameters<EmailOutboxLog>[0],
) {
  console.error(JSON.stringify(event));
}
