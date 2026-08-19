import { z } from "zod";
import { getServerEnv } from "@/server/config/env";
import {
  sessionTokenFromCookie,
  verifyRotationCsrfToken,
} from "@/server/auth/rotation-csrf";

export const ROTATION_HTTP_MAX_BYTES = 50 * 1024 * 1024;

export const rotationNoStoreHeaders = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
} as const;

export function isTrustedRotationMutationRequest(
  request: Request,
  adminId: string,
): boolean {
  const env = getServerEnv();
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (
    origin !== new URL(env.OVK_BASE_URL).origin ||
    (fetchSite !== null && fetchSite !== "same-origin")
  )
    return false;
  const sessionToken = sessionTokenFromCookie(
    request.headers.get("cookie"),
    env.NODE_ENV === "production",
  );
  const token = request.headers.get("x-ovk-csrf-token");
  return (
    !!sessionToken &&
    !!token &&
    verifyRotationCsrfToken({
      token,
      adminId,
      sessionToken,
      secret: env.AUTH_SECRET,
    })
  );
}

function skipWhitespace(text: string, index: number): number {
  while (index < text.length && /[\u0009\u000a\u000d\u0020]/.test(text[index]!))
    index += 1;
  return index;
}

function scanJsonString(
  text: string,
  start: number,
): { end: number; value: string } {
  if (text[start] !== '"') throw new Error("invalid_json");
  let index = start + 1;
  while (index < text.length) {
    const char = text[index]!;
    if (char === '"')
      return {
        end: index + 1,
        value: JSON.parse(text.slice(start, index + 1)) as string,
      };
    if (char === "\\") {
      index += 1;
      if (index >= text.length) throw new Error("invalid_json");
    } else if (char.codePointAt(0)! < 0x20) {
      throw new Error("invalid_json");
    }
    index += 1;
  }
  throw new Error("invalid_json");
}

function scanJsonValue(text: string, offset: number): number {
  let index = skipWhitespace(text, offset);
  const char = text[index];
  if (char === "{") {
    const keys = new Set<string>();
    index = skipWhitespace(text, index + 1);
    if (text[index] === "}") return index + 1;
    while (true) {
      const key = scanJsonString(text, index);
      if (keys.has(key.value)) throw new Error("duplicate_json_key");
      keys.add(key.value);
      index = skipWhitespace(text, key.end);
      if (text[index] !== ":") throw new Error("invalid_json");
      index = skipWhitespace(text, scanJsonValue(text, index + 1));
      if (text[index] === "}") return index + 1;
      if (text[index] !== ",") throw new Error("invalid_json");
      index = skipWhitespace(text, index + 1);
    }
  }
  if (char === "[") {
    index = skipWhitespace(text, index + 1);
    if (text[index] === "]") return index + 1;
    while (true) {
      index = skipWhitespace(text, scanJsonValue(text, index));
      if (text[index] === "]") return index + 1;
      if (text[index] !== ",") throw new Error("invalid_json");
      index = skipWhitespace(text, index + 1);
    }
  }
  if (char === '"') return scanJsonString(text, index).end;
  const primitiveEnd = (() => {
    let end = index;
    while (
      end < text.length &&
      !/[\u0009\u000a\u000d\u0020,\]\}]/.test(text[end]!)
    )
      end += 1;
    return end;
  })();
  if (primitiveEnd === index) throw new Error("invalid_json");
  JSON.parse(text.slice(index, primitiveEnd));
  return primitiveEnd;
}

export function parseStrictRotationJson(text: string): unknown {
  const end = skipWhitespace(text, scanJsonValue(text, 0));
  if (end !== text.length) throw new Error("invalid_json");
  return JSON.parse(text) as unknown;
}

export async function parseRotationJson(
  request: Request,
  acceptedContentTypes = ["application/json"],
): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.toLowerCase();
  if (!contentType || !acceptedContentTypes.includes(contentType))
    throw new Error("invalid_content_type");
  const contentLength = request.headers.get("content-length");
  if (
    contentLength &&
    (!/^[0-9]+$/.test(contentLength) ||
      Number(contentLength) > ROTATION_HTTP_MAX_BYTES)
  )
    throw new Error("body_too_large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > ROTATION_HTTP_MAX_BYTES)
    throw new Error("body_too_large");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return parseStrictRotationJson(text);
}

export const applicantRotationCreateSchema = z
  .object({
    electionId: z.string().min(1),
    targetPublicJwkB64url: z.string().min(1),
  })
  .strict();

export const lookupRotationCreateSchema = z
  .object({
    electionId: z.string().min(1),
    targetLookupHashVersion: z.number().int().positive(),
  })
  .strict();
