import { withAdminApi } from "@/lib/admin-auth";
import { NextResponse } from "next/server";
import { merchantErrorResponse, merchantHeaders, requireRetrievalRequest } from "@/lib/channels/google-merchant/access";
import { retrieveMerchantDashboard } from "@/lib/channels/google-merchant/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = withAdminApi(async (request: Request) => {
  try {
    await requireRetrievalRequest(request);
    return NextResponse.json(await retrieveMerchantDashboard(), { headers: merchantHeaders });
  } catch (error) { return merchantErrorResponse(error); }
});
