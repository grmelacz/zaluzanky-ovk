export function getTrustedClientIp(headers: Headers): string | null {
  const forwardedFor = headers.get("x-forwarded-for");

  if (forwardedFor) {
    const firstHop = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.length > 0);

    if (firstHop) {
      return firstHop;
    }
  }

  const realIp = headers.get("x-real-ip")?.trim();

  return realIp && realIp.length > 0 ? realIp : null;
}
