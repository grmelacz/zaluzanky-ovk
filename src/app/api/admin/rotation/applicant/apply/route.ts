import { NextResponse } from "next/server";
import {
  APPLICANT_ROTATION_RESULT_MEDIA_TYPE,
  applyApplicantRotationResult,
  RotationOperationError,
} from "@/server/admin/rotation-operation";
import {
  isTrustedRotationMutationRequest,
  parseRotationJson,
  rotationNoStoreHeaders,
} from "@/server/admin/rotation-http";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { getPrismaClient } from "@/server/db/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

export async function POST(request: Request) {
  const activeAdmin = await getActiveAdminSession();
  if (
    !activeAdmin ||
    !isTrustedRotationMutationRequest(request, activeAdmin.admin.id)
  )
    return new Response(null, { status: 403, headers: rotationNoStoreHeaders });
  try {
    const result = await applyApplicantRotationResult({
      prisma: getPrismaClient(),
      actorAdminId: activeAdmin.admin.id,
      result: await parseRotationJson(request, [
        APPLICANT_ROTATION_RESULT_MEDIA_TYPE,
      ]),
    });
    return NextResponse.json(
      { ok: true, ...result },
      { headers: rotationNoStoreHeaders },
    );
  } catch (error) {
    const code =
      error instanceof RotationOperationError ? error.code : "invalid_result";
    return NextResponse.json(
      { code, message: "Soubor rotace nelze použít." },
      { status: 400, headers: rotationNoStoreHeaders },
    );
  }
}
