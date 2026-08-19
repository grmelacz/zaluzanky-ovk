type RequestHeadersLike =
  | Headers
  | ReadonlyHeadersLike
  | Record<string, string | string[] | undefined | null>;

interface ReadonlyHeadersLike {
  get(name: string): string | null;
}

export function getTrustedClientIp(headers: RequestHeadersLike): string | null {
  const forwardedFor = getHeaderValue(headers, "x-forwarded-for");

  if (forwardedFor) {
    const firstHop = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.length > 0);

    if (firstHop) {
      return firstHop;
    }
  }

  const realIp = getHeaderValue(headers, "x-real-ip");

  return realIp && realIp.length > 0 ? realIp : null;
}

function getHeaderValue(
  headers: RequestHeadersLike,
  name: string,
): string | null {
  if (typeof headers.get === "function") {
    return headers.get(name)?.trim() ?? null;
  }

  const headerRecord = headers as Record<
    string,
    string | string[] | undefined | null
  >;
  const value = headerRecord[name] ?? headerRecord[name.toLowerCase()];

  if (Array.isArray(value)) {
    return value.join(",").trim() || null;
  }

  if (typeof value === "string") {
    return value.trim() || null;
  }

  return null;
}
