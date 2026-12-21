import { NextResponse } from "next/server";
import { merchantErrorResponse, merchantHeaders, requireMerchantWorkspaceAccess, requireRetrievalRequest } from "@/lib/channels/google-merchant/access";
import { retrieveMerchantDashboard } from "@/lib/channels/google-merchant/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const actor = await requireMerchantWorkspaceAccess(request.headers);
    await requireRetrievalRequest(request);
    return NextResponse.json(await retrieveMerchantDashboard(actor.id), { headers: merchantHeaders });
  } catch (error) { return merchantErrorResponse(error); }
}
