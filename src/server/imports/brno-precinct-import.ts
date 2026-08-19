import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  ArcGisImportError,
  brnoPrecinctImportConfig,
  fetchBrnoPrecinctSnapshot,
  type BrnoSourcePrecinct,
} from "@/server/imports/arcgis/brno-precincts";
import { getPrismaClient } from "@/server/db/client";
import { getCurrentPublicElection } from "@/server/public-registration/availability";

const STALE_AFTER_MS = 15 * 60 * 1_000;
const MAX_SERIALIZATION_ATTEMPTS = 3;
type ImportDb = PrismaClient;

export type ImportFailureCode =
  | "arcgis_unavailable"
  | "arcgis_invalid_response"
  | "source_validation_failed"
  | "import_in_progress"
  | "database_retry_exhausted"
  | "internal_error";

export interface ImportSummary {
  version: 3;
  fetchedRows: number;
  createdCityQuarters: number;
  updatedCityQuarters: number;
  createdPollingPlaces: number;
  updatedPollingPlaces: number;
  createdPrecincts: number;
  updatedPrecincts: number;
  unchangedPrecincts: number;
  missingSourceFeatures: number;
  conflicts: number;
}

interface Version2ImportSummary {
  version: 2;
  fetchedRows: number;
  createdPollingPlaces: number;
  updatedPollingPlaces: number;
  createdPrecincts: number;
  updatedPrecincts: number;
  unchangedPrecincts: number;
  missingSourceFeatures: number;
  conflicts: number;
}

interface LegacyImportSummary {
  version: 1;
  fetchedRows: number;
  createdDistricts: number;
  updatedDistricts: number;
  createdPrecincts: number;
  updatedPrecincts: number;
  unchangedPrecincts: number;
  missingSourceFeatures: number;
  conflicts: number;
}

export interface ImportConflict {
  kind:
    | "ACTIVE_PRECINCT_CHANGED"
    | "ACTIVE_PRECINCT_MISSING"
    | "PRECINCT_IDENTITY_COLLISION";
  precinctId: string | null;
  sourceFeatureId: string | null;
  precinctNumber: string | null;
  changedFields?: string[];
}

export interface ImportConflictReport {
  version: 1;
  conflicts: ImportConflict[];
}

export type BrnoImportResult =
  | { ok: true; runId: string; status: "SUCCEEDED"; summary: ImportSummary }
  | {
      ok: false;
      runId: string | null;
      status: "FAILED" | "CONFLICT";
      code: ImportFailureCode;
      summary?: ImportSummary;
    };

type DisplayImportSummary =
  ImportSummary | Version2ImportSummary | LegacyImportSummary;

export interface AdminImportRunList {
  items: Array<{
    id: string;
    status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CONFLICT";
    createdAt: Date;
    finishedAt: Date | null;
    summary: DisplayImportSummary | null;
    errorCode: string | null;
  }>;
  nextCursor: string | null;
}

export async function listBrnoImportRuns(
  cursor: string | undefined,
  prisma: ImportDb = getPrismaClient(),
): Promise<AdminImportRunList> {
  const election = await getCurrentPublicElection(prisma);
  if (!election) return { items: [], nextCursor: null };
  const cursorId =
    cursor && /^[A-Za-z0-9_-]+$/.test(cursor)
      ? Buffer.from(cursor, "base64url").toString("utf8")
      : undefined;
  const rows = await prisma.importRun.findMany({
    where: {
      electionId: election.id,
      sourceKey: brnoPrecinctImportConfig.sourceKey,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    take: 21,
    select: {
      id: true,
      status: true,
      createdAt: true,
      finishedAt: true,
      summaryJson: true,
      errorCode: true,
    },
  });
  const page = rows.slice(0, 20);
  return {
    items: page.map((row) => ({
      ...row,
      summary: isImportSummary(row.summaryJson) ? row.summaryJson : null,
    })),
    nextCursor:
      rows.length > 20
        ? Buffer.from(page.at(-1)!.id).toString("base64url")
        : null,
  };
}

export async function getBrnoImportRun(
  runId: string,
  prisma: ImportDb = getPrismaClient(),
) {
  const election = await getCurrentPublicElection(prisma);
  if (!election) return null;
  const run = await prisma.importRun.findFirst({
    where: {
      id: runId,
      electionId: election.id,
      sourceKey: brnoPrecinctImportConfig.sourceKey,
    },
    select: {
      id: true,
      status: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      summaryJson: true,
      conflictReportJson: true,
      errorCode: true,
      errorMessage: true,
    },
  });
  if (!run) return null;
  return {
    ...run,
    summary: isImportSummary(run.summaryJson) ? run.summaryJson : null,
    conflictReport: isConflictReport(run.conflictReportJson)
      ? run.conflictReportJson
      : null,
  };
}

function isImportSummary(value: unknown): value is DisplayImportSummary {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const keys =
    record.version === 3
      ? [
          "fetchedRows",
          "createdCityQuarters",
          "updatedCityQuarters",
          "createdPollingPlaces",
          "updatedPollingPlaces",
          "createdPrecincts",
          "updatedPrecincts",
          "unchangedPrecincts",
          "missingSourceFeatures",
          "conflicts",
        ]
      : record.version === 2
        ? [
            "fetchedRows",
            "createdPollingPlaces",
            "updatedPollingPlaces",
            "createdPrecincts",
            "updatedPrecincts",
            "unchangedPrecincts",
            "missingSourceFeatures",
            "conflicts",
          ]
        : record.version === 1
          ? [
              "fetchedRows",
              "createdDistricts",
              "updatedDistricts",
              "createdPrecincts",
              "updatedPrecincts",
              "unchangedPrecincts",
              "missingSourceFeatures",
              "conflicts",
            ]
          : [];
  return (
    keys.length > 0 &&
    keys.every((key) => {
      const count = record[key];
      return typeof count === "number" && Number.isInteger(count) && count >= 0;
    })
  );
}

function isConflictReport(value: unknown): value is ImportConflictReport {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { version?: unknown }).version === 1 &&
    Array.isArray((value as { conflicts?: unknown }).conflicts)
  );
}

function emptySummary(fetchedRows = 0): ImportSummary {
  return {
    version: 3,
    fetchedRows,
    createdCityQuarters: 0,
    updatedCityQuarters: 0,
    createdPollingPlaces: 0,
    updatedPollingPlaces: 0,
    createdPrecincts: 0,
    updatedPrecincts: 0,
    unchangedPrecincts: 0,
    missingSourceFeatures: 0,
    conflicts: 0,
  };
}

function isSerializationError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2034"
  );
}

function boundedErrorMessage(code: ImportFailureCode) {
  const messages: Record<ImportFailureCode, string> = {
    arcgis_unavailable: "Zdroj ArcGIS není dočasně dostupný.",
    arcgis_invalid_response: "Zdroj ArcGIS vrátil neplatná data.",
    source_validation_failed: "Zdroj ArcGIS obsahuje neplatná data.",
    import_in_progress: "Import pro aktuální volby již běží.",
    database_retry_exhausted:
      "Import nelze bezpečně dokončit kvůli souběžné změně.",
    internal_error: "Import se nepodařilo dokončit.",
  };
  return messages[code];
}

async function audit(
  client: Pick<ImportDb, "auditLog">,
  runId: string,
  actorAdminId: string,
  action: string,
  payload: Record<string, unknown>,
) {
  await client.auditLog.create({
    data: {
      actorType: "ADMIN",
      actorAdminId,
      entityType: "ImportRun",
      entityId: runId,
      action,
      payloadJson: payload as Prisma.InputJsonValue,
    },
  });
}

async function failRun(
  prisma: ImportDb,
  runId: string,
  actorAdminId: string,
  electionId: string,
  code: ImportFailureCode,
  summary?: ImportSummary,
) {
  await prisma.$transaction(async (tx) => {
    await tx.importRun.update({
      where: { id: runId },
      data: {
        status: "FAILED",
        errorCode: code,
        errorMessage: boundedErrorMessage(code),
        ...(summary
          ? { summaryJson: summary as unknown as Prisma.InputJsonValue }
          : {}),
        finishedAt: new Date(),
      },
    });
    await audit(tx, runId, actorAdminId, "admin_import_failed", {
      electionId,
      sourceKey: brnoPrecinctImportConfig.sourceKey,
      status: "FAILED",
      failureCode: code,
      ...(summary ? { summary } : {}),
    });
  });
}

export async function runBrnoPrecinctImport(options: {
  actorAdminId: string;
  prisma?: ImportDb;
  fetchSnapshot?: () => Promise<BrnoSourcePrecinct[]>;
  now?: Date;
}): Promise<BrnoImportResult> {
  const prisma = options.prisma ?? getPrismaClient();
  const now = options.now ?? new Date();
  const election = await getCurrentPublicElection(prisma);
  const actor = await prisma.adminUser.findFirst({
    where: { id: options.actorAdminId, isActive: true, role: "ADMIN" },
    select: { id: true },
  });
  if (!election || !actor) {
    return { ok: false, runId: null, status: "FAILED", code: "internal_error" };
  }

  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS);
  await prisma.importRun.updateMany({
    where: {
      electionId: election.id,
      sourceKey: brnoPrecinctImportConfig.sourceKey,
      status: { in: ["PENDING", "RUNNING"] },
      OR: [
        { startedAt: { lt: staleBefore } },
        { startedAt: null, createdAt: { lt: staleBefore } },
      ],
    },
    data: {
      status: "FAILED",
      errorCode: "internal_error",
      errorMessage: "Předchozí import vypršel.",
      finishedAt: now,
    },
  });

  let runId: string;
  try {
    const run = await prisma.$transaction(async (tx) => {
      const pending = await tx.importRun.findFirst({
        where: {
          electionId: election.id,
          sourceKey: brnoPrecinctImportConfig.sourceKey,
          status: { in: ["PENDING", "RUNNING"] },
        },
        select: { id: true },
      });
      if (pending) return null;
      const created = await tx.importRun.create({
        data: {
          electionId: election.id,
          sourceKey: brnoPrecinctImportConfig.sourceKey,
          status: "RUNNING",
          startedAt: now,
          createdByAdminId: actor.id,
        },
      });
      await audit(tx, created.id, actor.id, "admin_import_started", {
        electionId: election.id,
        sourceKey: brnoPrecinctImportConfig.sourceKey,
        status: "RUNNING",
      });
      return created;
    });
    if (!run) {
      return {
        ok: false,
        runId: null,
        status: "FAILED",
        code: "import_in_progress",
      };
    }
    runId = run.id;
  } catch {
    return {
      ok: false,
      runId: null,
      status: "FAILED",
      code: "import_in_progress",
    };
  }

  let sourceRows: BrnoSourcePrecinct[];
  try {
    sourceRows = await (options.fetchSnapshot ?? fetchBrnoPrecinctSnapshot)();
  } catch (error) {
    const code: ImportFailureCode =
      error instanceof ArcGisImportError ? error.code : "internal_error";
    await failRun(prisma, runId, actor.id, election.id, code);
    return { ok: false, runId, status: "FAILED", code };
  }
  if (
    new Set(sourceRows.map((row) => row.sourceFeatureId)).size !==
      sourceRows.length ||
    new Set(sourceRows.map((row) => row.precinctNumber)).size !==
      sourceRows.length
  ) {
    await failRun(
      prisma,
      runId,
      actor.id,
      election.id,
      "source_validation_failed",
    );
    return {
      ok: false,
      runId,
      status: "FAILED",
      code: "source_validation_failed",
    };
  }
  const quarterNames = new Map<string, string>();
  for (const row of sourceRows) {
    const existingName = quarterNames.get(row.cityQuarterNormalizedKey);
    if (existingName && existingName !== row.cityQuarterName) {
      await failRun(
        prisma,
        runId,
        actor.id,
        election.id,
        "source_validation_failed",
      );
      return {
        ok: false,
        runId,
        status: "FAILED",
        code: "source_validation_failed",
      };
    }
    quarterNames.set(row.cityQuarterNormalizedKey, row.cityQuarterName);
  }

  const summary = emptySummary(sourceRows.length);
  for (let attempt = 0; attempt < MAX_SERIALIZATION_ATTEMPTS; attempt += 1) {
    try {
      const outcome = await prisma.$transaction(
        async (tx) => applySnapshot(tx, election.id, sourceRows, summary),
        { isolationLevel: "Serializable" },
      );
      if (outcome.conflicts.length) {
        const conflictSummary = {
          ...summary,
          conflicts: outcome.conflicts.length,
          missingSourceFeatures: outcome.missingSourceFeatures,
        };
        await prisma.$transaction(async (tx) => {
          await tx.importRun.update({
            where: { id: runId },
            data: {
              status: "CONFLICT",
              summaryJson: conflictSummary as unknown as Prisma.InputJsonValue,
              conflictReportJson: {
                version: 1,
                conflicts: outcome.conflicts,
              } as unknown as Prisma.InputJsonValue,
              finishedAt: new Date(),
            },
          });
          await audit(tx, runId, actor.id, "admin_import_conflicted", {
            electionId: election.id,
            sourceKey: brnoPrecinctImportConfig.sourceKey,
            status: "CONFLICT",
            summary: conflictSummary,
          });
        });
        return {
          ok: false,
          runId,
          status: "CONFLICT",
          code: "internal_error",
          summary: conflictSummary,
        };
      }
      const finalSummary = {
        ...summary,
        ...outcome.summary,
        missingSourceFeatures: outcome.missingSourceFeatures,
      };
      await prisma.$transaction(async (tx) => {
        await tx.importRun.update({
          where: { id: runId },
          data: {
            status: "SUCCEEDED",
            summaryJson: finalSummary as unknown as Prisma.InputJsonValue,
            finishedAt: new Date(),
            errorCode: null,
            errorMessage: null,
          },
        });
        await audit(tx, runId, actor.id, "admin_import_succeeded", {
          electionId: election.id,
          sourceKey: brnoPrecinctImportConfig.sourceKey,
          status: "SUCCEEDED",
          summary: finalSummary,
        });
      });
      return { ok: true, runId, status: "SUCCEEDED", summary: finalSummary };
    } catch (error) {
      if (
        isSerializationError(error) &&
        attempt < MAX_SERIALIZATION_ATTEMPTS - 1
      ) {
        continue;
      }
      const code: ImportFailureCode = isSerializationError(error)
        ? "database_retry_exhausted"
        : "internal_error";
      await failRun(prisma, runId, actor.id, election.id, code, summary);
      return { ok: false, runId, status: "FAILED", code, summary };
    }
  }
  return {
    ok: false,
    runId,
    status: "FAILED",
    code: "database_retry_exhausted",
  };
}

async function applySnapshot(
  tx: Prisma.TransactionClient,
  electionId: string,
  rows: BrnoSourcePrecinct[],
  baseSummary: ImportSummary,
) {
  const sourceIds = new Set(rows.map((row) => row.sourceFeatureId));
  const existing = await tx.precinct.findMany({
    where: {
      electionId,
      sourceDataset: brnoPrecinctImportConfig.sourceKey,
    },
    include: {
      pollingPlace: {
        select: {
          id: true,
          name: true,
          address: true,
          cityQuarter: { select: { name: true, normalizedKey: true } },
        },
      },
      applications: {
        where: { status: "ACTIVE" },
        select: { id: true },
      },
    },
  });
  const allByNumber = await tx.precinct.findMany({
    where: { electionId },
    select: {
      id: true,
      precinctNumber: true,
      sourceDataset: true,
      sourceFeatureId: true,
    },
  });
  const existingBySource = new Map(
    existing.map((row) => [row.sourceFeatureId, row]),
  );
  const conflicts: ImportConflict[] = [];
  let missingSourceFeatures = 0;

  for (const old of existing) {
    if (!sourceIds.has(old.sourceFeatureId)) {
      if (old.applications.length) {
        conflicts.push({
          kind: "ACTIVE_PRECINCT_MISSING",
          precinctId: old.id,
          sourceFeatureId: old.sourceFeatureId,
          precinctNumber: old.precinctNumber,
        });
      } else {
        missingSourceFeatures += 1;
      }
    }
  }

  for (const row of rows) {
    const collision = allByNumber.find(
      (candidate) =>
        candidate.precinctNumber === row.precinctNumber &&
        !(
          candidate.sourceDataset === brnoPrecinctImportConfig.sourceKey &&
          candidate.sourceFeatureId === row.sourceFeatureId
        ),
    );
    if (collision) {
      conflicts.push({
        kind: "PRECINCT_IDENTITY_COLLISION",
        precinctId: collision.id,
        sourceFeatureId: row.sourceFeatureId,
        precinctNumber: row.precinctNumber,
      });
      continue;
    }
    const old = existingBySource.get(row.sourceFeatureId);
    if (!old || !old.applications.length) continue;
    const changedFields: string[] = [];
    if (old.precinctNumber !== row.precinctNumber) {
      changedFields.push("precinctNumber");
    }
    if (old.pollingPlace.name !== row.pollingPlaceName) {
      changedFields.push("pollingPlaceName");
    }
    if (old.pollingPlace.address !== row.pollingPlaceAddress) {
      changedFields.push("pollingPlaceAddress");
    }
    if (
      old.pollingPlace.cityQuarter?.normalizedKey ??
      "" !== row.cityQuarterNormalizedKey
    ) {
      changedFields.push("cityQuarterName");
    }
    if (changedFields.length) {
      conflicts.push({
        kind: "ACTIVE_PRECINCT_CHANGED",
        precinctId: old.id,
        sourceFeatureId: row.sourceFeatureId,
        precinctNumber: row.precinctNumber,
        changedFields,
      });
    }
  }

  if (conflicts.length) {
    return { conflicts, missingSourceFeatures, summary: baseSummary };
  }

  const summary = { ...baseSummary };
  const cityQuarterIds = new Map<string, string>();
  const cityQuarters = new Map<string, string>();
  for (const row of rows) {
    const existingName = cityQuarters.get(row.cityQuarterNormalizedKey);
    if (existingName && existingName !== row.cityQuarterName) {
      throw new ArcGisImportError(
        "source_validation_failed",
        "Zdroj obsahuje nejednoznačnou městskou čtvrť.",
      );
    }
    cityQuarters.set(row.cityQuarterNormalizedKey, row.cityQuarterName);
  }
  for (const [normalizedKey, name] of cityQuarters) {
    const current = await tx.cityQuarter.findUnique({
      where: { electionId_normalizedKey: { electionId, normalizedKey } },
      select: { id: true, name: true },
    });
    if (!current) {
      const created = await tx.cityQuarter.create({
        data: { electionId, normalizedKey, name },
        select: { id: true },
      });
      cityQuarterIds.set(normalizedKey, created.id);
      summary.createdCityQuarters += 1;
    } else {
      cityQuarterIds.set(normalizedKey, current.id);
      if (current.name !== name) {
        await tx.cityQuarter.update({
          where: { id: current.id },
          data: { name },
        });
        summary.updatedCityQuarters += 1;
      }
    }
  }
  const pollingPlaceIds = new Map<string, string>();
  for (const row of rows) {
    const key = `${row.pollingPlaceName}\u001f${row.pollingPlaceAddress}`;
    const cityQuarterId = cityQuarterIds.get(row.cityQuarterNormalizedKey);
    if (!cityQuarterId)
      throw new Error("City-quarter import invariant failed.");
    if (pollingPlaceIds.has(key)) continue;
    const current = await tx.pollingPlace.findUnique({
      where: {
        electionId_name_address: {
          electionId,
          name: row.pollingPlaceName,
          address: row.pollingPlaceAddress,
        },
      },
      select: { id: true, cityQuarterId: true },
    });
    if (current) {
      pollingPlaceIds.set(key, current.id);
      if (current.cityQuarterId !== cityQuarterId) {
        await tx.pollingPlace.update({
          where: { id: current.id },
          data: { cityQuarterId },
        });
        summary.updatedPollingPlaces += 1;
      }
    } else {
      const created = await tx.pollingPlace.create({
        data: {
          electionId,
          name: row.pollingPlaceName,
          address: row.pollingPlaceAddress,
          cityQuarterId,
        },
        select: { id: true },
      });
      pollingPlaceIds.set(key, created.id);
      summary.createdPollingPlaces += 1;
    }
  }

  for (const row of rows) {
    const key = `${row.pollingPlaceName}\u001f${row.pollingPlaceAddress}`;
    const pollingPlaceId = pollingPlaceIds.get(key);
    if (!pollingPlaceId) {
      throw new Error("Polling-place import invariant failed.");
    }
    const old = existingBySource.get(row.sourceFeatureId);
    const data = {
      pollingPlaceId,
      precinctNumber: row.precinctNumber,
      sourceUpdatedAt: row.sourceUpdatedAt,
      sourcePayload: row.sourcePayload as Prisma.InputJsonValue,
    };
    if (!old) {
      await tx.precinct.create({
        data: {
          electionId,
          sourceDataset: brnoPrecinctImportConfig.sourceKey,
          sourceFeatureId: row.sourceFeatureId,
          ...data,
        },
      });
      summary.createdPrecincts += 1;
    } else if (
      old.pollingPlaceId === pollingPlaceId &&
      old.precinctNumber === row.precinctNumber &&
      old.sourceUpdatedAt?.getTime() === row.sourceUpdatedAt?.getTime()
    ) {
      summary.unchangedPrecincts += 1;
    } else {
      await tx.precinct.update({ where: { id: old.id }, data });
      summary.updatedPrecincts += 1;
    }
  }

  return { conflicts: [], missingSourceFeatures, summary };
}
