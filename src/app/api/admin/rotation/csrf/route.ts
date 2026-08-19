import { NextResponse } from "next/server";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import {
  createRotationCsrfToken,
  sessionTokenFromCookie,
} from "@/server/auth/rotation-csrf";
import { rotationNoStoreHeaders } from "@/server/admin/rotation-http";
import { getServerEnv } from "@/server/config/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

export async function GET(request: Request) {
  const activeAdmin = await getActiveAdminSession();
  const env = getServerEnv();
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const sessionToken = sessionTokenFromCookie(
    request.headers.get("cookie"),
    env.NODE_ENV === "production",
  );
  if (
    !activeAdmin ||
    !sessionToken ||
    origin !== new URL(env.OVK_BASE_URL).origin ||
    (fetchSite !== null && fetchSite !== "same-origin")
  ) {
    return new Response(null, { status: 403, headers: rotationNoStoreHeaders });
  }
  return NextResponse.json(
    {
      token: createRotationCsrfToken({
        adminId: activeAdmin.admin.id,
        sessionToken,
        secret: env.AUTH_SECRET,
      }),
    },
    { headers: rotationNoStoreHeaders },
  );
}
