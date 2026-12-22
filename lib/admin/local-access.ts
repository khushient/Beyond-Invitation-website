import "server-only";

const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const loopbackAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// npm run dev binds to loopback. Next also sets forwarded headers on direct requests.
export function isLocalAdminRequest(headers: Headers) {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.VERCEL || process.env.VERCEL_ENV || process.env.NETLIFY
  ) return false;

  const host = headers.get("host")?.toLowerCase();
  if (!host || !loopbackHost.test(host) || headers.has("forwarded")) return false;

  const forwardedHost = headers.get("x-forwarded-host")?.toLowerCase();
  const address = headers.get("x-forwarded-for");
  if (forwardedHost !== undefined && forwardedHost !== host) return false;
  if (address !== null && !loopbackAddresses.has(address)) return false;

  const origin = headers.get("origin");
  const protocol = headers.get("x-forwarded-proto") ?? "http";
  return origin === null || origin === `${protocol}://${host}`;
}
