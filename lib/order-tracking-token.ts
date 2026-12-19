import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[a-f0-9]{64}$/;

/** Reissue the original private links only to the holder of the random attempt ID.
 * Neither the stored salt and hashes nor a tracking link can produce a receipt. */
export function checkoutToken(
  attemptId: string,
  salt: string,
  purpose: "tracking" | "receipt",
) {
  const token = createHmac("sha256", attemptId)
    .update(`website-order:v1:${purpose}:${salt}`)
    .digest("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

export function verifyOrderTrackingToken(token: unknown, hash: unknown): boolean {
  if (typeof token !== "string" || !TOKEN.test(token) ||
      typeof hash !== "string" || !HASH.test(hash)) return false;
  const candidate = createHash("sha256").update(token).digest();
  return timingSafeEqual(candidate, Buffer.from(hash, "hex"));
}
