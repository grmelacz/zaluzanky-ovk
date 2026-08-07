import { NextResponse } from "next/server";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { getServerEnv } from "@/server/config/env";
import { getPrismaClient } from "@/server/db/client";
import {
  AdminExportError,
  buildAdminApplicationsExport,
  createCsvExportStream,
  createXlsxExportStream,
  exportFilename,
  parseAdminApplicationExportFormData,
} from "@/server/admin/exports";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

export async function POST(request: Request) {
  const activeAdmin = await getActiveAdminSession();
  if (!activeAdmin || !isSameOrigin(request)) return new Response(null, { status: 403 });
  try {
    const input = parseAdminApplicationExportFormData(await request.formData());
    const result = await buildAdminApplicationsExport(input);
    const body = result.input.format === "csv"
      ? createCsvExportStream(result.records, result.env)
      : createXlsxExportStream(result.records, result.env);
    await getPrismaClient().auditLog.create({ data: {
      actorType: "ADMIN", actorAdminId: activeAdmin.admin.id, entityType: "ApplicationExport",
      entityId: result.electionId ?? "no-default-election", action: "admin_applications_exported",
      payloadJson: { electionId: result.electionId, format: result.input.format, status: result.input.status,
        cityQuarterId: result.input.cityQuarterId, pollingPlaceId: result.input.pollingPlaceId,
        hasExactLookup: Boolean(result.input.lookupDigest), rowCount: result.records.length },
    } });
    const contentType = result.input.format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    return new Response(body, { headers: downloadHeaders(contentType, exportFilename(result.input.format)) });
  } catch (error) {
    const code = error instanceof AdminExportError ? error.code : "export_failed";
    await getPrismaClient().auditLog.create({ data: { actorType: "ADMIN", actorAdminId: activeAdmin.admin.id, entityType: "ApplicationExport", entityId: "failed", action: "admin_applications_export_failed", payloadJson: { code, ...(error instanceof AdminExportError && error.applicationId ? { applicationId: error.applicationId } : {}) } } });
    const message = error instanceof AdminExportError ? error.message : "Export se nepodařilo dokončit.";
    return NextResponse.json({ code, message }, { status: 400, headers: noStoreHeaders() });
  }
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return origin === new URL(getServerEnv().OVK_BASE_URL).origin && (fetchSite === null || fetchSite === "same-origin");
}
function noStoreHeaders(): HeadersInit { return { "Cache-Control": "private, no-store, no-cache, must-revalidate", Pragma: "no-cache", "X-Content-Type-Options": "nosniff" }; }
function downloadHeaders(contentType: string, filename: string): HeadersInit { return { ...noStoreHeaders(), "Content-Type": contentType, "Content-Disposition": `attachment; filename="${filename}"` }; }
