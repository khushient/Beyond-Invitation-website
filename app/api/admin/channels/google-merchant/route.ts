import { withAdminApi } from "@/lib/admin-auth";
import { NextResponse } from "next/server";
import { merchantErrorResponse, merchantHeaders } from "@/lib/channels/google-merchant/access";
import { getMerchantDashboard } from "@/lib/channels/google-merchant/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withAdminApi(async () => {
  try {
    return NextResponse.json(await getMerchantDashboard(), { headers: merchantHeaders });
  } catch (error) { return merchantErrorResponse(error); }
});
