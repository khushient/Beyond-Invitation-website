import { withAdminApi } from "@/lib/admin-auth";
import { NextResponse } from "next/server";
import { paymentReconciliation } from "@/lib/admin/payment-reconciliation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (request: Request) => {
  const params = new URL(request.url).searchParams;
  const result = await paymentReconciliation({
    filter: params.get("filter") ?? undefined,
    cursor: params.get("cursor") ?? undefined,
    reference: params.get("reference")?.trim(),
  });
  return NextResponse.json(
    result.report ?? { error: result.error },
    {
      status: result.status,
      headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
    },
  );
});
