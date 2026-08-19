import { NextResponse } from "next/server";
import { adminApplicationListSchema } from "@/lib/validation/admin-applications";
import { listAdminApplications } from "@/server/admin/applications";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { getServerEnv } from "@/server/config/env";
import { normalizeLookupValue } from "@/lib/crypto/lookup-digest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

const noStoreHeaders = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
} as const;

export async function POST(request: Request) {
  const activeAdmin = await getActiveAdminSession();
  if (!activeAdmin || !isSameOrigin(request)) {
    return new Response(null, { status: 403, headers: noStoreHeaders });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "invalid_filter", message: "Neplatný filtr aplikací." },
      { status: 400, headers: noStoreHeaders },
    );
  }
  const parsed = adminApplicationListSchema.safeParse(body);
  if (!parsed.success || !parsed.data.lookupKind || !parsed.data.lookupValue) {
    return NextResponse.json(
      { code: "invalid_filter", message: "Neplatný filtr aplikací." },
      { status: 400, headers: noStoreHeaders },
    );
  }
  const lookupValue = normalizeLookupValue(
    parsed.data.lookupKind,
    parsed.data.lookupValue,
  );
  if (!lookupValue)
    return NextResponse.json(
      { code: "invalid_filter", message: "Neplatný filtr aplikací." },
      { status: 400, headers: noStoreHeaders },
    );
  const result = await listAdminApplications({ ...parsed.data, lookupValue });
  return NextResponse.json(
    {
      election: result.election,
      items: result.items,
      nextCursor: result.nextCursor,
    },
    { headers: noStoreHeaders },
  );
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return (
    origin === new URL(getServerEnv().OVK_BASE_URL).origin &&
    (fetchSite === null || fetchSite === "same-origin")
  );
}
