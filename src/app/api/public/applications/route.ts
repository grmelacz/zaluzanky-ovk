import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/server/config/env";
import { getPrismaClient } from "@/server/db/client";
import { submitPublicApplication } from "@/server/registration/public-application";
import { getTrustedClientIp } from "@/server/public-registration/request-ip";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

export async function POST(request: Request) {
  const prisma = getPrismaClient();
  const now = new Date();
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    try {
      await prisma.auditLog.create({
        data: {
          actorType: "SYSTEM",
          entityType: "PublicApplicationSubmission",
          entityId: randomUUID(),
          action: "public_registration_rejected",
          payloadJson: {
            reason: "invalid_json",
            createdAt: now.toISOString(),
          },
        },
      });
    } catch {
      console.error("Failed to persist public registration invalid JSON audit log.");
    }

    return NextResponse.json(
      {
        code: "validation_error",
        message: "Tělo požadavku je neplatné.",
      },
      { status: 400 },
    );
  }

  const result = await submitPublicApplication(body, {
    prisma,
    env: getServerEnv(),
    requestHeaders: request.headers,
    trustedClientIp: getTrustedClientIp(request.headers),
  });

  return NextResponse.json(
    {
      ...result.response,
    },
    {
      status: result.status,
    },
  );
}
