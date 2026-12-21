import { NextResponse } from "next/server";
import { merchantErrorResponse, merchantHeaders, requireMerchantWorkspaceAccess } from "@/lib/channels/google-merchant/access";
import { getMerchantDashboard } from "@/lib/channels/google-merchant/service";
import { ChannelError } from "@/lib/channels/core/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireMerchantWorkspaceAccess(request?.headers);
  } catch (error) {
    if (error instanceof ChannelError && ["SIGN_IN_REQUIRED", "ADMIN_REQUIRED", "AUTH_UNAVAILABLE"].includes(error.code)) {
      // The public file workspace must not expose server account or configuration details.
      return NextResponse.json({
        mode: "disabled", retrievalEnabled: false, connectionStatus: "file_workspace",
        snapshot: { account: null, dataSources: null, products: null, lastSuccessAt: null, lastError: null, lastRun: null },
      }, { headers: merchantHeaders });
    }
    return merchantErrorResponse(error);
  }
  try {
    return NextResponse.json(await getMerchantDashboard(), { headers: merchantHeaders });
  } catch (error) { return merchantErrorResponse(error); }
}
