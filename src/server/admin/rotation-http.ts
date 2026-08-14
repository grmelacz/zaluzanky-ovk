import { z } from "zod";
import { getServerEnv } from "@/server/config/env";
import { sessionTokenFromCookie, verifyRotationCsrfToken } from "@/server/auth/rotation-csrf";

export const ROTATION_HTTP_MAX_BYTES = 50 * 1024 * 1024;

export const rotationNoStoreHeaders = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
} as const;

export function isTrustedRotationMutationRequest(request: Request, adminId: string): boolean {
  const env = getServerEnv();
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (origin !== new URL(env.OVK_BASE_URL).origin || (fetchSite !== null && fetchSite !== "same-origin")) return false;
  const sessionToken = sessionTokenFromCookie(request.headers.get("cookie"), env.NODE_ENV === "production");
  const token = request.headers.get("x-ovk-csrf-token");
  return !!sessionToken && !!token && verifyRotationCsrfToken({ token, adminId, sessionToken, secret: env.AUTH_SECRET });
}

export async function parseRotationJson(request: Request): Promise<unknown> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && (!/^[0-9]+$/.test(contentLength) || Number(contentLength) > ROTATION_HTTP_MAX_BYTES)) throw new Error("body_too_large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > ROTATION_HTTP_MAX_BYTES) throw new Error("body_too_large");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return JSON.parse(text) as unknown;
}

export const applicantRotationCreateSchema = z.object({
  electionId: z.string().min(1),
  targetPublicJwkB64url: z.string().min(1),
}).strict();
