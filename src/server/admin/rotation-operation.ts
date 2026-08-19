import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { calculateJwkThumbprint } from "jose";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  parseApplicantJweProtectedHeader,
  parseApplicantPublicJwkB64url,
} from "@/server/crypto/applicant-jwe";

export const ROTATION_OPERATION_TTL_MS = 24 * 60 * 60 * 1000;
export const ROTATION_MAX_RECORDS = 10_000;
export const APPLICANT_ROTATION_REQUEST_MEDIA_TYPE =
  "application/vnd.ovk.applicant-key-rotation-request+json; charset=utf-8";
export const APPLICANT_ROTATION_RESULT_MEDIA_TYPE =
  "application/vnd.ovk.applicant-key-rotation-result+json; charset=utf-8";
export const LOOKUP_ROTATION_REQUEST_MEDIA_TYPE =
  "application/vnd.ovk.lookup-hmac-rotation-request+json; charset=utf-8";
export const LOOKUP_ROTATION_RESULT_MEDIA_TYPE =
  "application/vnd.ovk.lookup-hmac-rotation-result+json; charset=utf-8";

const base64url32ByteSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .superRefine((value, ctx) => {
    const decoded = Buffer.from(value, "base64url");
    if (decoded.byteLength !== 32 || decoded.toString("base64url") !== value) {
      ctx.addIssue({
        code: "custom",
        message: "Expected a canonical 32-byte base64url value.",
      });
    }
  });

export const rotationSnapshotRecordSchema = z
  .object({
    applicationId: z.string().min(1),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const rotationSnapshotSchema = z
  .array(rotationSnapshotRecordSchema)
  .max(ROTATION_MAX_RECORDS)
  .superRefine((records, ctx) => {
    if (
      records.some(
        (record, index) =>
          index > 0 &&
          records[index - 1]!.applicationId >= record.applicationId,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Rotation records must be ordered by application ID.",
      });
    }
  });

export type RotationSnapshot = z.infer<typeof rotationSnapshotSchema>;

export function createRotationNonce(): string {
  return randomBytes(32).toString("base64url");
}

export function parseRotationNonce(value: string): string {
  return base64url32ByteSchema.parse(value);
}

export function createRotationNonceCommitment(nonce: string): string {
  return createHash("sha256")
    .update(Buffer.from(parseRotationNonce(nonce), "base64url"))
    .digest("hex");
}

export function matchesRotationNonceCommitment(
  nonce: string,
  commitment: string,
): boolean {
  if (!/^[a-f0-9]{64}$/.test(commitment)) return false;
  const expected = Buffer.from(createRotationNonceCommitment(nonce), "hex");
  return timingSafeEqual(expected, Buffer.from(commitment, "hex"));
}

export function fingerprintApplicantRotationRecord(record: {
  id: string;
  encryptedPayload: string;
  encryptionVersion: number;
  encryptionKeyId: string;
  electionId: string;
  precinctId: string;
  status: "ACTIVE" | "RELEASED";
  pollingPlaceId: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        record.id,
        record.encryptedPayload,
        record.encryptionVersion,
        record.encryptionKeyId,
        record.electionId,
        record.precinctId,
        record.pollingPlaceId,
        record.status,
      ]),
    )
    .digest("hex");
}

export function expiresAtForRotation(now = new Date()): Date {
  return new Date(now.getTime() + ROTATION_OPERATION_TTL_MS);
}

const applicantRotationRequestRecordSchema = z
  .object({
    applicationId: z.string().min(1),
    precinctId: z.string().min(1),
    pollingPlaceId: z.string().min(1),
    encryptionKeyId: z.string().min(1),
    jwe: z.string().min(1),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const applicantRotationRequestSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z.string().min(1),
    kind: z.literal("APPLICANT_JWE"),
    electionId: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    nonce: base64url32ByteSchema,
    sourceEncryptionKeyId: z.string().min(1),
    targetEncryptionKeyId: z.string().min(1),
    recordCount: z.number().int().min(0).max(ROTATION_MAX_RECORDS),
    records: z
      .array(applicantRotationRequestRecordSchema)
      .max(ROTATION_MAX_RECORDS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.recordCount !== value.records.length)
      ctx.addIssue({ code: "custom", message: "Record count mismatch." });
    if (
      value.records.some(
        (record, index) =>
          index > 0 &&
          value.records[index - 1]!.applicationId >= record.applicationId,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Records must be ordered by application ID.",
      });
    }
  });

export type ApplicantRotationRequest = z.infer<
  typeof applicantRotationRequestSchema
>;

export const applicantRotationResultSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z.string().min(1),
    kind: z.literal("APPLICANT_JWE"),
    electionId: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    nonce: base64url32ByteSchema,
    sourceEncryptionKeyId: z.string().min(1),
    targetEncryptionKeyId: z.string().min(1),
    recordCount: z.number().int().min(0).max(ROTATION_MAX_RECORDS),
    records: z
      .array(
        z
          .object({ applicationId: z.string().min(1), jwe: z.string().min(1) })
          .strict(),
      )
      .max(ROTATION_MAX_RECORDS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.recordCount !== value.records.length)
      ctx.addIssue({ code: "custom", message: "Record count mismatch." });
    if (
      value.records.some(
        (record, index) =>
          index > 0 &&
          value.records[index - 1]!.applicationId >= record.applicationId,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Records must be ordered by application ID.",
      });
  });

export type ApplicantRotationResult = z.infer<
  typeof applicantRotationResultSchema
>;

const lookupHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
// The lookup tool derives hashes from locally decrypted payloads. It therefore receives the
// encrypted source record and immutable associations, never plaintext or the old lookup hashes.
const lookupRotationRequestRecordSchema = applicantRotationRequestRecordSchema;
const lookupRotationResultRecordSchema = z
  .object({
    applicationId: z.string().min(1),
    emailHash: lookupHashSchema,
    phoneHash: lookupHashSchema,
  })
  .strict();
export const lookupRotationRequestSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z.string().min(1),
    kind: z.literal("LOOKUP_HMAC"),
    electionId: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    nonce: base64url32ByteSchema,
    sourceLookupHashVersion: z.number().int().positive(),
    targetLookupHashVersion: z.number().int().positive(),
    recordCount: z.number().int().min(0).max(ROTATION_MAX_RECORDS),
    records: z
      .array(lookupRotationRequestRecordSchema)
      .max(ROTATION_MAX_RECORDS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.targetLookupHashVersion !== value.sourceLookupHashVersion + 1 ||
      value.recordCount !== value.records.length ||
      value.records.some(
        (record, index) =>
          index > 0 &&
          value.records[index - 1]!.applicationId >= record.applicationId,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid lookup rotation contract.",
      });
  });
export const lookupRotationResultSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z.string().min(1),
    kind: z.literal("LOOKUP_HMAC"),
    electionId: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    nonce: base64url32ByteSchema,
    sourceLookupHashVersion: z.number().int().positive(),
    targetLookupHashVersion: z.number().int().positive(),
    recordCount: z.number().int().min(0).max(ROTATION_MAX_RECORDS),
    records: z
      .array(lookupRotationResultRecordSchema)
      .max(ROTATION_MAX_RECORDS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.targetLookupHashVersion !== value.sourceLookupHashVersion + 1 ||
      value.recordCount !== value.records.length ||
      value.records.some(
        (record, index) =>
          index > 0 &&
          value.records[index - 1]!.applicationId >= record.applicationId,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid lookup rotation contract.",
      });
  });
export type LookupRotationRequest = z.infer<typeof lookupRotationRequestSchema>;
export type LookupRotationResult = z.infer<typeof lookupRotationResultSchema>;

export function parseLookupRotationKey(value: string): Uint8Array {
  return Buffer.from(base64url32ByteSchema.parse(value), "base64url");
}
export function fingerprintLookupRotationRecord(record: {
  id: string;
  emailHash: string;
  phoneHash: string;
  lookupHashVersion: number;
  electionId: string;
  status: "ACTIVE" | "RELEASED";
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        record.id,
        record.emailHash,
        record.phoneHash,
        record.lookupHashVersion,
        record.electionId,
        record.status,
      ]),
    )
    .digest("hex");
}

export class RotationOperationError extends Error {
  constructor(
    public readonly code: RotationOperationErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type RotationOperationErrorCode =
  | "conflict"
  | "expired"
  | "invalid_result"
  | "invalid_target_key"
  | "not_found"
  | "replayed"
  | "snapshot_changed"
  | "too_many_records";

type ApplicantRotationOperation = {
  id: string;
  electionId: string;
  kind: "APPLICANT_JWE";
  status: "PENDING" | "APPLIED" | "EXPIRED";
  sourceEncryptionKeyId: string | null;
  targetEncryptionKeyId: string | null;
  expectedRecordCount: number;
  snapshotJson: Prisma.JsonValue;
  nonceCommitment: string;
  createdAt: Date;
  expiresAt: Date;
};

const applicationRotationSelect = {
  id: true,
  encryptedPayload: true,
  encryptionVersion: true,
  encryptionKeyId: true,
  electionId: true,
  precinctId: true,
  status: true,
  precinct: { select: { pollingPlaceId: true } },
} satisfies Prisma.ApplicationSelect;

function assertApplicantOperation(operation: {
  kind: string;
  sourceEncryptionKeyId: string | null;
  targetEncryptionKeyId: string | null;
}): asserts operation is {
  kind: "APPLICANT_JWE";
  sourceEncryptionKeyId: string;
  targetEncryptionKeyId: string;
} {
  if (
    operation.kind !== "APPLICANT_JWE" ||
    !operation.sourceEncryptionKeyId ||
    !operation.targetEncryptionKeyId
  ) {
    throw new RotationOperationError(
      "invalid_result",
      "Operation metadata is invalid.",
    );
  }
}

function assertExactApplicantResult(
  result: ApplicantRotationResult,
  operation: ApplicantRotationOperation,
): void {
  assertApplicantOperation(operation);
  if (
    result.operationId !== operation.id ||
    result.electionId !== operation.electionId ||
    result.kind !== operation.kind ||
    result.createdAt !== operation.createdAt.toISOString() ||
    result.expiresAt !== operation.expiresAt.toISOString() ||
    result.sourceEncryptionKeyId !== operation.sourceEncryptionKeyId ||
    result.targetEncryptionKeyId !== operation.targetEncryptionKeyId ||
    result.recordCount !== operation.expectedRecordCount
  ) {
    throw new RotationOperationError(
      "invalid_result",
      "Rotation result does not match its operation.",
    );
  }
  if (
    !matchesRotationNonceCommitment(result.nonce, operation.nonceCommitment)
  ) {
    throw new RotationOperationError(
      "invalid_result",
      "Rotation result nonce is invalid.",
    );
  }
}

function assertResultMatchesSnapshot(
  result: ApplicantRotationResult,
  snapshot: RotationSnapshot,
): void {
  if (snapshot.length !== result.records.length) {
    throw new RotationOperationError(
      "invalid_result",
      "Rotation result record count is invalid.",
    );
  }
  for (let index = 0; index < snapshot.length; index += 1) {
    if (
      snapshot[index]!.applicationId !== result.records[index]!.applicationId
    ) {
      throw new RotationOperationError(
        "invalid_result",
        "Rotation result application IDs are invalid.",
      );
    }
  }
}

function assertCurrentApplicantSnapshot(
  applications: Array<
    Prisma.ApplicationGetPayload<{ select: typeof applicationRotationSelect }>
  >,
  snapshot: RotationSnapshot,
): void {
  if (applications.length !== snapshot.length) {
    throw new RotationOperationError(
      "snapshot_changed",
      "The retained application set has changed.",
    );
  }
  for (let index = 0; index < applications.length; index += 1) {
    const application = applications[index]!;
    const expected = snapshot[index]!;
    const fingerprint = fingerprintApplicantRotationRecord({
      ...application,
      pollingPlaceId: application.precinct.pollingPlaceId,
    });
    if (
      application.id !== expected.applicationId ||
      fingerprint !== expected.fingerprint
    ) {
      throw new RotationOperationError(
        "snapshot_changed",
        "The retained application set has changed.",
      );
    }
  }
}

function isPrismaConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2002" || error.code === "P2034")
  );
}

async function runSerializable<T>(
  prisma: PrismaClient,
  operation: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt === 2 || !isPrismaConflict(error)) throw error;
    }
  }
  throw new Error("Unreachable serialization retry state.");
}

export async function createApplicantRotationOperation(input: {
  prisma: PrismaClient;
  actorAdminId: string;
  electionId: string;
  targetPublicJwkB64url: string;
  now?: Date;
}): Promise<{ request: ApplicantRotationRequest; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const targetKeyId = await Promise.resolve(input.targetPublicJwkB64url)
    .then(parseApplicantPublicJwkB64url)
    .then(calculateJwkThumbprint)
    .catch(() => {
      throw new RotationOperationError(
        "invalid_target_key",
        "Invalid target applicant key.",
      );
    });
  const nonce = createRotationNonce();
  const result = await runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        await tx.rotationOperation.updateMany({
          where: {
            electionId: input.electionId,
            status: "PENDING",
            expiresAt: { lte: now },
          },
          data: { status: "EXPIRED" },
        });
        const applications = await tx.application.findMany({
          where: { electionId: input.electionId },
          orderBy: { id: "asc" },
          take: ROTATION_MAX_RECORDS + 1,
          select: applicationRotationSelect,
        });
        if (applications.length > ROTATION_MAX_RECORDS)
          throw new RotationOperationError(
            "too_many_records",
            "Rotation may contain at most 10,000 records.",
          );
        const sourceKeyIds = [
          ...new Set(
            applications.map((application) => application.encryptionKeyId),
          ),
        ];
        if (sourceKeyIds.length === 0) {
          throw new RotationOperationError(
            "conflict",
            "The election has no retained applications to rotate.",
          );
        }
        if (sourceKeyIds.length > 1)
          throw new RotationOperationError(
            "conflict",
            "All retained applications must use one source applicant key.",
          );
        const sourceEncryptionKeyId = sourceKeyIds[0]!;
        if (sourceEncryptionKeyId === targetKeyId)
          throw new RotationOperationError(
            "invalid_target_key",
            "Target applicant key must differ from the source key.",
          );
        const records = applications.map((application) => {
          parseApplicantJweProtectedHeader(
            application.encryptedPayload,
            application.encryptionKeyId,
          );
          return {
            applicationId: application.id,
            precinctId: application.precinctId,
            pollingPlaceId: application.precinct.pollingPlaceId,
            encryptionKeyId: application.encryptionKeyId,
            jwe: application.encryptedPayload,
            fingerprint: fingerprintApplicantRotationRecord({
              ...application,
              pollingPlaceId: application.precinct.pollingPlaceId,
            }),
          };
        });
        const snapshot = rotationSnapshotSchema.parse(
          records.map(({ applicationId, fingerprint }) => ({
            applicationId,
            fingerprint,
          })),
        );
        const operation = await tx.rotationOperation.create({
          data: {
            electionId: input.electionId,
            kind: "APPLICANT_JWE",
            sourceEncryptionKeyId,
            targetEncryptionKeyId: targetKeyId,
            expectedRecordCount: records.length,
            snapshotJson: snapshot,
            nonceCommitment: createRotationNonceCommitment(nonce),
            createdByAdminId: input.actorAdminId,
            createdAt: now,
            expiresAt: expiresAtForRotation(now),
          },
        });
        await tx.auditLog.create({
          data: {
            actorType: "ADMIN",
            actorAdminId: input.actorAdminId,
            entityType: "RotationOperation",
            entityId: operation.id,
            action: "applicant_rotation_operation_created",
            payloadJson: {
              electionId: input.electionId,
              kind: "APPLICANT_JWE",
              recordCount: records.length,
              sourceEncryptionKeyId,
              targetEncryptionKeyId: targetKeyId,
            },
          },
        });
        return { operation, records };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
  return {
    expiresAt: result.operation.expiresAt,
    request: applicantRotationRequestSchema.parse({
      schemaVersion: 1,
      operationId: result.operation.id,
      kind: "APPLICANT_JWE",
      electionId: input.electionId,
      createdAt: result.operation.createdAt.toISOString(),
      expiresAt: result.operation.expiresAt.toISOString(),
      nonce,
      sourceEncryptionKeyId: result.operation.sourceEncryptionKeyId,
      targetEncryptionKeyId: result.operation.targetEncryptionKeyId,
      recordCount: result.records.length,
      records: result.records,
    }),
  };
}

export function applicantRotationRequestFilename(operationId: string): string {
  if (!/^[a-z0-9]{20,32}$/.test(operationId))
    throw new RotationOperationError(
      "invalid_result",
      "Operation ID is unsafe for a filename.",
    );
  return `ovk-applicant-key-rotation-${operationId}.request.json`;
}

export function applicantRotationResultFilename(operationId: string): string {
  if (!/^[a-z0-9]{20,32}$/.test(operationId))
    throw new RotationOperationError(
      "invalid_result",
      "Operation ID is unsafe for a filename.",
    );
  return `ovk-applicant-key-rotation-${operationId}.result.json`;
}

export function lookupRotationRequestFilename(operationId: string): string {
  if (!/^[a-z0-9]{20,32}$/.test(operationId))
    throw new RotationOperationError(
      "invalid_result",
      "Operation ID is unsafe for a filename.",
    );
  return `ovk-lookup-hmac-rotation-${operationId}.request.json`;
}

export function lookupRotationResultFilename(operationId: string): string {
  if (!/^[a-z0-9]{20,32}$/.test(operationId))
    throw new RotationOperationError(
      "invalid_result",
      "Operation ID is unsafe for a filename.",
    );
  return `ovk-lookup-hmac-rotation-${operationId}.result.json`;
}

export async function validateApplicantRotationResult(input: {
  prisma: PrismaClient;
  result: unknown;
  now?: Date;
}): Promise<{ operationId: string; recordCount: number }> {
  const result = applicantRotationResultSchema.parse(input.result);
  const now = input.now ?? new Date();
  return runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        const operation = await tx.rotationOperation.findUnique({
          where: { id: result.operationId },
        });
        if (!operation || operation.kind !== "APPLICANT_JWE")
          throw new RotationOperationError(
            "not_found",
            "Rotation operation was not found.",
          );
        assertApplicantOperation(operation);
        if (operation.status === "APPLIED")
          throw new RotationOperationError(
            "replayed",
            "Rotation operation was already applied.",
          );
        if (operation.status === "EXPIRED" || operation.expiresAt <= now)
          throw new RotationOperationError(
            "expired",
            "Rotation operation has expired.",
          );
        assertExactApplicantResult(result, operation);
        const snapshot = rotationSnapshotSchema.parse(operation.snapshotJson);
        assertResultMatchesSnapshot(result, snapshot);
        for (const record of result.records)
          parseApplicantJweProtectedHeader(
            record.jwe,
            operation.targetEncryptionKeyId,
          );
        const applications = await tx.application.findMany({
          where: { electionId: operation.electionId },
          orderBy: { id: "asc" },
          select: applicationRotationSelect,
        });
        assertCurrentApplicantSnapshot(applications, snapshot);
        return {
          operationId: operation.id,
          recordCount: result.records.length,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}

export async function applyApplicantRotationResult(input: {
  prisma: PrismaClient;
  actorAdminId: string;
  result: unknown;
  now?: Date;
}): Promise<{ operationId: string; recordCount: number }> {
  const result = applicantRotationResultSchema.parse(input.result);
  const now = input.now ?? new Date();
  return runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        const operation = await tx.rotationOperation.findUnique({
          where: { id: result.operationId },
        });
        if (!operation || operation.kind !== "APPLICANT_JWE")
          throw new RotationOperationError(
            "not_found",
            "Rotation operation was not found.",
          );
        assertApplicantOperation(operation);
        if (operation.status === "APPLIED")
          throw new RotationOperationError(
            "replayed",
            "Rotation operation was already applied.",
          );
        if (operation.status === "EXPIRED" || operation.expiresAt <= now)
          throw new RotationOperationError(
            "expired",
            "Rotation operation has expired.",
          );
        assertExactApplicantResult(result, operation);
        const snapshot = rotationSnapshotSchema.parse(operation.snapshotJson);
        assertResultMatchesSnapshot(result, snapshot);
        for (const record of result.records)
          parseApplicantJweProtectedHeader(
            record.jwe,
            operation.targetEncryptionKeyId,
          );
        const applications = await tx.application.findMany({
          where: { electionId: operation.electionId },
          orderBy: { id: "asc" },
          select: applicationRotationSelect,
        });
        assertCurrentApplicantSnapshot(applications, snapshot);
        const consume = await tx.rotationOperation.updateMany({
          where: {
            id: operation.id,
            status: "PENDING",
            expiresAt: { gt: now },
          },
          data: {
            status: "APPLIED",
            appliedAt: now,
            appliedByAdminId: input.actorAdminId,
          },
        });
        if (consume.count !== 1)
          throw new RotationOperationError(
            "replayed",
            "Rotation operation is no longer pending.",
          );
        for (const record of result.records) {
          await tx.application.update({
            where: { id: record.applicationId },
            data: {
              encryptedPayload: record.jwe,
              encryptionKeyId: operation.targetEncryptionKeyId,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            actorType: "ADMIN",
            actorAdminId: input.actorAdminId,
            entityType: "RotationOperation",
            entityId: operation.id,
            action: "applicant_rotation_operation_applied",
            payloadJson: {
              electionId: operation.electionId,
              kind: operation.kind,
              recordCount: result.records.length,
              sourceEncryptionKeyId: operation.sourceEncryptionKeyId,
              targetEncryptionKeyId: operation.targetEncryptionKeyId,
            },
          },
        });
        return {
          operationId: operation.id,
          recordCount: result.records.length,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}

type LookupRotationOperation = {
  id: string;
  electionId: string;
  kind: "LOOKUP_HMAC";
  status: "PENDING" | "APPLIED" | "EXPIRED";
  sourceLookupHashVersion: number | null;
  targetLookupHashVersion: number | null;
  expectedRecordCount: number;
  snapshotJson: Prisma.JsonValue;
  nonceCommitment: string;
  createdAt: Date;
  expiresAt: Date;
};

const lookupRotationSelect = {
  id: true,
  emailHash: true,
  phoneHash: true,
  lookupHashVersion: true,
  electionId: true,
  status: true,
  encryptedPayload: true,
  encryptionKeyId: true,
  precinctId: true,
  precinct: { select: { pollingPlaceId: true } },
} satisfies Prisma.ApplicationSelect;

function assertLookupOperation(operation: {
  kind: string;
  sourceLookupHashVersion: number | null;
  targetLookupHashVersion: number | null;
}): asserts operation is {
  kind: "LOOKUP_HMAC";
  sourceLookupHashVersion: number;
  targetLookupHashVersion: number;
} {
  if (
    operation.kind !== "LOOKUP_HMAC" ||
    !operation.sourceLookupHashVersion ||
    !operation.targetLookupHashVersion
  ) {
    throw new RotationOperationError(
      "invalid_result",
      "Operation metadata is invalid.",
    );
  }
}

function assertExactLookupResult(
  result: LookupRotationResult,
  operation: LookupRotationOperation,
): void {
  assertLookupOperation(operation);
  if (
    result.operationId !== operation.id ||
    result.electionId !== operation.electionId ||
    result.kind !== operation.kind ||
    result.createdAt !== operation.createdAt.toISOString() ||
    result.expiresAt !== operation.expiresAt.toISOString() ||
    result.sourceLookupHashVersion !== operation.sourceLookupHashVersion ||
    result.targetLookupHashVersion !== operation.targetLookupHashVersion ||
    result.recordCount !== operation.expectedRecordCount ||
    !matchesRotationNonceCommitment(result.nonce, operation.nonceCommitment)
  )
    throw new RotationOperationError(
      "invalid_result",
      "Rotation result does not match its operation.",
    );
}

function assertCurrentLookupSnapshot(
  applications: Array<
    Prisma.ApplicationGetPayload<{ select: typeof lookupRotationSelect }>
  >,
  snapshot: RotationSnapshot,
): void {
  if (applications.length !== snapshot.length)
    throw new RotationOperationError(
      "snapshot_changed",
      "The retained application set has changed.",
    );
  for (let index = 0; index < applications.length; index += 1) {
    const application = applications[index]!;
    const expected = snapshot[index]!;
    const fingerprint = fingerprintLookupRotationRecord(application);
    if (
      application.id !== expected.applicationId ||
      fingerprint !== expected.fingerprint
    ) {
      throw new RotationOperationError(
        "snapshot_changed",
        "The retained application set has changed.",
      );
    }
  }
}

function assertExactLookupResultRecords(
  result: LookupRotationResult,
  snapshot: RotationSnapshot,
): void {
  if (result.records.length !== snapshot.length)
    throw new RotationOperationError(
      "invalid_result",
      "Rotation result record count is invalid.",
    );
  for (let index = 0; index < snapshot.length; index += 1) {
    if (
      result.records[index]!.applicationId !== snapshot[index]!.applicationId
    ) {
      throw new RotationOperationError(
        "invalid_result",
        "Rotation result application IDs are invalid.",
      );
    }
  }
}

export async function createLookupRotationOperation(input: {
  prisma: PrismaClient;
  actorAdminId: string;
  electionId: string;
  targetLookupHashVersion: number;
  now?: Date;
}): Promise<{ request: LookupRotationRequest; expiresAt: Date }> {
  const now = input.now ?? new Date();
  if (
    !Number.isSafeInteger(input.targetLookupHashVersion) ||
    input.targetLookupHashVersion < 1
  ) {
    throw new RotationOperationError(
      "invalid_result",
      "Invalid target lookup hash version.",
    );
  }
  const nonce = createRotationNonce();
  const result = await runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        await tx.rotationOperation.updateMany({
          where: {
            electionId: input.electionId,
            status: "PENDING",
            expiresAt: { lte: now },
          },
          data: { status: "EXPIRED" },
        });
        const applications = await tx.application.findMany({
          where: { electionId: input.electionId },
          orderBy: { id: "asc" },
          take: ROTATION_MAX_RECORDS + 1,
          select: lookupRotationSelect,
        });
        if (applications.length > ROTATION_MAX_RECORDS)
          throw new RotationOperationError(
            "too_many_records",
            "Rotation may contain at most 10,000 records.",
          );
        const sourceVersions = [
          ...new Set(
            applications.map((application) => application.lookupHashVersion),
          ),
        ];
        if (sourceVersions.length !== 1)
          throw new RotationOperationError(
            "conflict",
            "All retained applications must use one lookup hash version.",
          );
        const sourceLookupHashVersion = sourceVersions[0];
        if (
          !sourceLookupHashVersion ||
          input.targetLookupHashVersion !== sourceLookupHashVersion + 1
        ) {
          throw new RotationOperationError(
            "invalid_result",
            "Target lookup hash version must be the next version.",
          );
        }
        const records = applications.map((application) => {
          parseApplicantJweProtectedHeader(
            application.encryptedPayload,
            application.encryptionKeyId,
          );
          return {
            applicationId: application.id,
            precinctId: application.precinctId,
            pollingPlaceId: application.precinct.pollingPlaceId,
            encryptionKeyId: application.encryptionKeyId,
            jwe: application.encryptedPayload,
            fingerprint: fingerprintLookupRotationRecord(application),
          };
        });
        const snapshot = rotationSnapshotSchema.parse(
          records.map(({ applicationId, fingerprint }) => ({
            applicationId,
            fingerprint,
          })),
        );
        const operation = await tx.rotationOperation.create({
          data: {
            electionId: input.electionId,
            kind: "LOOKUP_HMAC",
            sourceLookupHashVersion,
            targetLookupHashVersion: input.targetLookupHashVersion,
            expectedRecordCount: records.length,
            snapshotJson: snapshot,
            nonceCommitment: createRotationNonceCommitment(nonce),
            createdByAdminId: input.actorAdminId,
            createdAt: now,
            expiresAt: expiresAtForRotation(now),
          },
        });
        await tx.auditLog.create({
          data: {
            actorType: "ADMIN",
            actorAdminId: input.actorAdminId,
            entityType: "RotationOperation",
            entityId: operation.id,
            action: "lookup_rotation_operation_created",
            payloadJson: {
              electionId: input.electionId,
              kind: "LOOKUP_HMAC",
              recordCount: records.length,
              sourceLookupHashVersion,
              targetLookupHashVersion: input.targetLookupHashVersion,
            },
          },
        });
        return { operation, records };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
  return {
    expiresAt: result.operation.expiresAt,
    request: lookupRotationRequestSchema.parse({
      schemaVersion: 1,
      operationId: result.operation.id,
      kind: "LOOKUP_HMAC",
      electionId: input.electionId,
      createdAt: result.operation.createdAt.toISOString(),
      expiresAt: result.operation.expiresAt.toISOString(),
      nonce,
      sourceLookupHashVersion: result.operation.sourceLookupHashVersion,
      targetLookupHashVersion: result.operation.targetLookupHashVersion,
      recordCount: result.records.length,
      records: result.records,
    }),
  };
}

async function validateLookupRotationResultInTransaction(input: {
  tx: Prisma.TransactionClient;
  result: LookupRotationResult;
  now: Date;
}): Promise<LookupRotationOperation> {
  const operation = await input.tx.rotationOperation.findUnique({
    where: { id: input.result.operationId },
  });
  if (!operation || operation.kind !== "LOOKUP_HMAC")
    throw new RotationOperationError(
      "not_found",
      "Rotation operation was not found.",
    );
  assertLookupOperation(operation);
  if (operation.status === "APPLIED")
    throw new RotationOperationError(
      "replayed",
      "Rotation operation was already applied.",
    );
  if (operation.status === "EXPIRED" || operation.expiresAt <= input.now)
    throw new RotationOperationError(
      "expired",
      "Rotation operation has expired.",
    );
  assertExactLookupResult(input.result, operation);
  const snapshot = rotationSnapshotSchema.parse(operation.snapshotJson);
  assertExactLookupResultRecords(input.result, snapshot);
  const applications = await input.tx.application.findMany({
    where: { electionId: operation.electionId },
    orderBy: { id: "asc" },
    select: lookupRotationSelect,
  });
  assertCurrentLookupSnapshot(applications, snapshot);
  return operation;
}

export async function validateLookupRotationResult(input: {
  prisma: PrismaClient;
  result: unknown;
  now?: Date;
}): Promise<{ operationId: string; recordCount: number }> {
  const result = lookupRotationResultSchema.parse(input.result);
  const now = input.now ?? new Date();
  return runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        const operation = await validateLookupRotationResultInTransaction({
          tx,
          result,
          now,
        });
        return {
          operationId: operation.id,
          recordCount: result.records.length,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}

export async function applyLookupRotationResult(input: {
  prisma: PrismaClient;
  actorAdminId: string;
  result: unknown;
  now?: Date;
}): Promise<{ operationId: string; recordCount: number }> {
  const result = lookupRotationResultSchema.parse(input.result);
  const now = input.now ?? new Date();
  return runSerializable(input.prisma, () =>
    input.prisma.$transaction(
      async (tx) => {
        const operation = await validateLookupRotationResultInTransaction({
          tx,
          result,
          now,
        });
        const targetLookupHashVersion = operation.targetLookupHashVersion;
        if (!targetLookupHashVersion)
          throw new RotationOperationError(
            "invalid_result",
            "Operation metadata is invalid.",
          );
        const consume = await tx.rotationOperation.updateMany({
          where: {
            id: operation.id,
            status: "PENDING",
            expiresAt: { gt: now },
          },
          data: {
            status: "APPLIED",
            appliedAt: now,
            appliedByAdminId: input.actorAdminId,
          },
        });
        if (consume.count !== 1)
          throw new RotationOperationError(
            "replayed",
            "Rotation operation is no longer pending.",
          );
        for (const record of result.records) {
          await tx.application.update({
            where: { id: record.applicationId },
            data: {
              emailHash: record.emailHash,
              phoneHash: record.phoneHash,
              lookupHashVersion: targetLookupHashVersion,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            actorType: "ADMIN",
            actorAdminId: input.actorAdminId,
            entityType: "RotationOperation",
            entityId: operation.id,
            action: "lookup_rotation_operation_applied",
            payloadJson: {
              electionId: operation.electionId,
              kind: operation.kind,
              recordCount: result.records.length,
              sourceLookupHashVersion: operation.sourceLookupHashVersion,
              targetLookupHashVersion: operation.targetLookupHashVersion,
            },
          },
        });
        return {
          operationId: operation.id,
          recordCount: result.records.length,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}
