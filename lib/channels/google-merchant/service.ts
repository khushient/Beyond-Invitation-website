import "server-only";
import { requireAdmin } from "@/lib/admin-auth";

import { ChannelError, type ChannelMode, type MerchantSnapshot } from "@/lib/channels/core/types";
import { getMerchantConfig } from "./config";
import { createGoogleMerchantClient } from "./client";
import { getMockMerchantSnapshot } from "./mock";
import { readMerchantSnapshot } from "./repository";
import { runMerchantSync } from "./sync";

export interface MerchantDashboardData {
  mode: ChannelMode;
  retrievalEnabled: boolean;
  connectionStatus: "file_workspace" | "not_configured" | "local_mock" | "snapshot_available" | "awaiting_retrieval";
  snapshot: MerchantSnapshot;
}

const emptySnapshot = (): MerchantSnapshot => ({ account: null, dataSources: null, products: null, lastSuccessAt: null, lastError: null, lastRun: null });

/** Only called after route authorization. GET never contacts Google or writes data. */
export async function getMerchantDashboard(): Promise<MerchantDashboardData> {
  await requireAdmin();
  const config = getMerchantConfig();
  if (config.mode === "disabled") return { mode: "disabled", retrievalEnabled: false, connectionStatus: "not_configured", snapshot: emptySnapshot() };
  if (config.mode === "mock") return { mode: "mock", retrievalEnabled: false, connectionStatus: "local_mock", snapshot: await getMockMerchantSnapshot() };
  if (!config.accountId) throw new ChannelError("CHANNEL_DISABLED", "Missing Merchant account.");
  const snapshot = await readMerchantSnapshot(config.accountId);
  return { mode: "live", retrievalEnabled: config.retrievalEnabled, connectionStatus: snapshot.lastSuccessAt ? "snapshot_available" : "awaiting_retrieval", snapshot };
}

/** No Google mutation exists. Persisting a retrieval still requires an explicit staff action. */
export async function retrieveMerchantDashboard(): Promise<MerchantDashboardData> {
  const actor = await requireAdmin();
  const config = getMerchantConfig();
  if (config.mode === "mock") return getMerchantDashboard();
  if (config.mode === "disabled") throw new ChannelError("CHANNEL_DISABLED", "Google Merchant is disabled.", 409);
  if (!config.retrievalEnabled) throw new ChannelError("RETRIEVAL_DISABLED", "Live retrieval is disabled.", 403);
  if (!config.accountId) throw new ChannelError("CHANNEL_DISABLED", "Missing Merchant account.", 409);
  const snapshot = await runMerchantSync(createGoogleMerchantClient(), actor.id, { accountId: config.accountId });
  return { mode: "live", retrievalEnabled: true, connectionStatus: "snapshot_available", snapshot };
}
