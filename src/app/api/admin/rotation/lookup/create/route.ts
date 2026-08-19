import { NextResponse } from "next/server";
import {
  createLookupRotationOperation,
  LOOKUP_ROTATION_REQUEST_MEDIA_TYPE,
  lookupRotationRequestFilename,
  RotationOperationError,
} from "@/server/admin/rotation-operation";
import {
  isTrustedRotationMutationRequest,
  lookupRotationCreateSchema,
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
  ) {
    return new Response(null, { status: 403, headers: rotationNoStoreHeaders });
  }
  try {
    const input = lookupRotationCreateSchema.parse(
      await parseRotationJson(request),
    );
    const result = await createLookupRotationOperation({
      prisma: getPrismaClient(),
      actorAdminId: activeAdmin.admin.id,
      ...input,
    });
    return new Response(JSON.stringify(result.request), {
      headers: {
        ...rotationNoStoreHeaders,
        "Content-Type": LOOKUP_ROTATION_REQUEST_MEDIA_TYPE,
        "Content-Disposition": `attachment; filename="${lookupRotationRequestFilename(result.request.operationId)}"`,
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
