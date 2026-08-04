import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";

export type WorkerOperationalState = "healthy" | "degraded" | "failed";
export interface EmailOutboxDiagnostics {
  statusCounts: Record<string, number>;
  dueCount: number;
  oldestDuePendingAt: Date | null;
  staleProcessingCount: number;
  recentDeadLetterCodes: string[];
  state: WorkerOperationalState;
}
export function classifyWorkerOperationalState(input: {
  databaseReachable: boolean;
  dueCount: number;
  oldestDuePendingAt: Date | null;
  staleProcessingCount: number;
  now?: Date;
}): WorkerOperationalState {
  const now = input.now ?? new Date();
  if (
    !input.databaseReachable ||
    (input.oldestDuePendingAt &&
      now.getTime() - input.oldestDuePendingAt.getTime() > 60 * 60_000)
  )
    return "failed";
  if (
    input.staleProcessingCount > 0 ||
    input.dueCount >= 25 ||
    (input.oldestDuePendingAt &&
      now.getTime() - input.oldestDuePendingAt.getTime() > 10 * 60_000)
  )
    return "degraded";
  return "healthy";
}
export async function getEmailOutboxDiagnostics(
  prisma: PrismaClient = getPrismaClient(),
  now = new Date(),
): Promise<EmailOutboxDiagnostics> {
  const staleBefore = new Date(now.getTime() - 10 * 60_000);
  const [grouped, dueCount, oldest, stale, deadLetters] = await Promise.all([
    prisma.emailOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.emailOutbox.count({
      where: { status: "PENDING", availableAt: { lte: now } },
    }),
    prisma.emailOutbox.findFirst({
      where: { status: "PENDING", availableAt: { lte: now } },
      orderBy: [{ availableAt: "asc" }, { id: "asc" }],
      select: { availableAt: true },
    }),
    prisma.emailOutbox.count({
      where: { status: "PROCESSING", claimedAt: { lt: staleBefore } },
    }),
    prisma.emailOutbox.findMany({
      where: { status: "DEAD_LETTER", lastError: { not: null } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { lastError: true },
    }),
  ]);
  const statusCounts = Object.fromEntries(
    grouped.map((row) => [row.status, row._count._all]),
  );
  return {
    statusCounts,
    dueCount,
    oldestDuePendingAt: oldest?.availableAt ?? null,
    staleProcessingCount: stale,
    recentDeadLetterCodes: deadLetters.flatMap((row) =>
      row.lastError ? [row.lastError] : [],
    ),
    state: classifyWorkerOperationalState({
      databaseReachable: true,
      dueCount,
      oldestDuePendingAt: oldest?.availableAt ?? null,
      staleProcessingCount: stale,
      now,
    }),
  };
}
export async function requeueDeadLetterOutbox(
  id: string,
  prisma: PrismaClient = getPrismaClient(),
  now = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.emailOutbox.findUnique({
      where: { id },
      select: { id: true, status: true, attempts: true, lastError: true },
    });
    if (!row || row.status !== "DEAD_LETTER") return false;
    const updated = await tx.emailOutbox.updateMany({
      where: { id, status: "DEAD_LETTER" },
      data: {
        status: "PENDING",
        availableAt: now,
        attempts: 0,
        claimedAt: null,
        claimedBy: null,
        sentAt: null,
        lastError: null,
      },
    });
    if (updated.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        actorType: "SYSTEM",
        entityType: "EmailOutbox",
        entityId: id,
        action: "email_outbox_dead_letter_requeued",
        payloadJson: {
          priorStatus: row.status,
          priorAttempts: row.attempts,
          priorFailureCode: row.lastError,
        },
      },
    });
    return true;
  });
}
