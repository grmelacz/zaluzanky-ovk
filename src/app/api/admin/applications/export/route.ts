import { NextResponse } from "next/server";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { getServerEnv } from "@/server/config/env";
import { getPrismaClient } from "@/server/db/client";
import {
  ApplicantBundleError,
  applicantBundleFilename,
  buildApplicantBundle,
} from "@/server/admin/applicant-bundle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

export async function POST(request: Request) {
  const activeAdmin = await getActiveAdminSession();
  if (!activeAdmin || !isSameOrigin(request))
    return new Response(null, { status: 403 });
  try {
    await request.formData();
    const result = await buildApplicantBundle();
    if (!result)
      return NextResponse.json(
        {
          code: "no_active_election",
          message: "Aktuální volby nejsou dostupné.",
        },
        { status: 404, headers: noStoreHeaders() },
      );
    await getPrismaClient().auditLog.create({
      data: {
        actorType: "ADMIN",
        actorAdminId: activeAdmin.admin.id,
        entityType: "ApplicationExport",
        entityId: result.election.id,
        action: "admin_applicant_bundle_exported",
        payloadJson: {
          electionId: result.election.id,
          rowCount: result.recordCount,
        },
      },
    });
    return new Response(JSON.stringify(result), {
      headers: downloadHeaders(
        "application/json; charset=utf-8",
        applicantBundleFilename(),
      ),
    });
  } catch (error) {
    const code =
      error instanceof ApplicantBundleError ? error.code : "export_failed";
    await getPrismaClient().auditLog.create({
      data: {
        actorType: "ADMIN",
        actorAdminId: activeAdmin.admin.id,
        entityType: "ApplicationExport",
        entityId: "failed",
        action: "admin_applicant_bundle_export_failed",
        payloadJson: { code },
      },
    });
    const message =
      error instanceof ApplicantBundleError
        ? error.message
        : "Export se nepodařilo dokončit.";
    return NextResponse.json(
      { code, message },
      { status: 400, headers: noStoreHeaders() },
    );
  }
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return (
    origin === new URL(getServerEnv().OVK_BASE_URL).origin &&
    (fetchSite === null || fetchSite === "same-origin")
  );
}
function noStoreHeaders(): HeadersInit {
  return {
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
  };
}
function downloadHeaders(contentType: string, filename: string): HeadersInit {
  return {
    ...noStoreHeaders(),
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
  };
}
