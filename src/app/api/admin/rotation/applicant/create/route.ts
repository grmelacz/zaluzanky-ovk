import { NextResponse } from "next/server";
import {
  applicantRotationRequestFilename,
  APPLICANT_ROTATION_REQUEST_MEDIA_TYPE,
  createApplicantRotationOperation,
  RotationOperationError,
} from "@/server/admin/rotation-operation";
import {
  applicantRotationCreateSchema,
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
    const input = applicantRotationCreateSchema.parse(
      await parseRotationJson(request),
    );
    const result = await createApplicantRotationOperation({
      prisma: getPrismaClient(),
      actorAdminId: activeAdmin.admin.id,
      ...input,
    });
    return new Response(JSON.stringify(result.request), {
      headers: {
        ...rotationNoStoreHeaders,
        "Content-Type": APPLICANT_ROTATION_REQUEST_MEDIA_TYPE,
        "Content-Disposition": `attachment; filename="${applicantRotationRequestFilename(result.request.operationId)}"`,
      },
    });
  } catch (error) {
    const code =
      error instanceof RotationOperationError ? error.code : "invalid_request";
    return NextResponse.json(
      { code, message: "Operaci rotace se nepodařilo vytvořit." },
      { status: 400, headers: rotationNoStoreHeaders },
    );
  }
}
