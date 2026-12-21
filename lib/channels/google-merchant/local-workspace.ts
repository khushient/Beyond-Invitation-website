/** Pure, Edge-compatible check. This exemption can expose synthetic data only. */
export function isLocalMerchantMockEnvironment() {
  return process.env.GOOGLE_MERCHANT_MODE === "mock" && process.env.NODE_ENV === "development" &&
    !process.env.VERCEL && !process.env.VERCEL_ENV;
}

export function isLocalMerchantMockRequest(requestHeaders?: Pick<Headers, "get">) {
  if (!isLocalMerchantMockEnvironment() || !requestHeaders) return false;
  const host = requestHeaders.get("host");
  if (!host) return false;
  // Next.js supplies this even for direct localhost requests; reject proxy rewrites.
  const forwardedHost = requestHeaders.get("x-forwarded-host");
  if (forwardedHost && forwardedHost !== host) return false;
  try {
    const url = new URL(`http://${host}`);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.pathname !== "/") return false;
    const origin = requestHeaders.get("origin");
    if (origin) {
      const source = new URL(origin);
      if (!["http:", "https:"].includes(source.protocol) || source.host !== url.host) return false;
    }
    return true;
  } catch { return false; }
}
