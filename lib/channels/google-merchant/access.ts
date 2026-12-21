import "server-only";

import { NextResponse } from "next/server";
import { FulfillmentAdminError, getFulfillmentAdmin } from "@/lib/admin-auth";
import { ChannelError } from "@/lib/channels/core/types";
import { isLocalMerchantMockRequest } from "./local-workspace";
export { isLocalMerchantMockEnvironment, isLocalMerchantMockRequest } from "./local-workspace";

export const merchantHeaders = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Live data always uses the existing server-managed staff boundary. */
export async function requireMerchantAdmin() {
  try { return await getFulfillmentAdmin(); }
  catch (error) {
    if (error instanceof FulfillmentAdminError) {
      throw new ChannelError(error.code, error.status === 401 ? "Sign in to access Channel Management." : "An administrator account is required for Channel Management.", error.status);
    }
    throw new ChannelError("AUTH_UNAVAILABLE", "Administrator sign-in is temporarily unavailable.");
  }
}

export async function requireMerchantWorkspaceAccess(requestHeaders?: Pick<Headers, "get">) {
  if (isLocalMerchantMockRequest(requestHeaders)) return { id: "local-mock" };
  return requireMerchantAdmin();
}

export function merchantErrorResponse(error: unknown) {
  // Upstream errors and database details must never be serialized to the browser.
  const code = error instanceof ChannelError ? error.code : "CHANNEL_UNAVAILABLE";
  const status = error instanceof ChannelError ? error.status : 503;
  const messages: Record<string, string> = {
    SIGN_IN_REQUIRED: "Sign in to access Channel Management.",
    ADMIN_REQUIRED: "An administrator account is required for Channel Management.",
    AUTH_UNAVAILABLE: "Administrator sign-in is temporarily unavailable.",
    API_NOT_ENABLED: "Enable Merchant API in the service account's Google Cloud project before retrieving products.",
    DEVELOPER_REGISTRATION_REQUIRED: "Complete Merchant API developer registration for the service account's Google Cloud project before retrieving products.",
    ACCESS_DENIED: "Google denied access to the Merchant account. Check the Merchant account ID and add the configured service-account email under Merchant Center People and access.",
    INVALID_ORIGIN: "Open Channel Management on this website to retrieve products.",
    CONFIRM_RETRIEVAL: "Confirm the retrieval from the Channel Management dashboard.",
    RETRIEVAL_DISABLED: "Live retrieval is disabled. Complete setup and enable retrieval after approval.",
    CHANNEL_DISABLED: "Google Merchant is not configured.",
    CHANNEL_SYNC_BUSY: "A retrieval is already running. Refresh the snapshot shortly.",
  };
  return NextResponse.json({ error: messages[code] ?? "Merchant information is unavailable. Check the server configuration and retrieval history.", code }, { status, headers: merchantHeaders });
}

export async function requireRetrievalRequest(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw new ChannelError("INVALID_ORIGIN", "Invalid origin.", 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" || Number(request.headers.get("content-length")) > 128) {
    throw new ChannelError("CONFIRM_RETRIEVAL", "Invalid retrieval confirmation.", 400);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ChannelError("CONFIRM_RETRIEVAL", "Missing confirmation.", 400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 128) { await reader.cancel(); throw new ChannelError("CONFIRM_RETRIEVAL", "Invalid confirmation.", 400); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || (body as Record<string, unknown>).confirmRetrieval !== true) throw new Error();
  } catch { throw new ChannelError("CONFIRM_RETRIEVAL", "Missing confirmation.", 400); }
}
