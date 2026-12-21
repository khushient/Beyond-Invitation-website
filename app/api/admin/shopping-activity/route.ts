import { withAdminApi } from "@/lib/admin-auth";
import { NextResponse } from "next/server";
import {
  ShoppingActivityError,
  listShoppingActivity,
  shoppingActivityHeaders,
} from "@/lib/shopping-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (request: Request) => {
  try {
    return NextResponse.json(
      await listShoppingActivity(
        new URL(request.url).searchParams.get("cursor"),
      ),
      { headers: shoppingActivityHeaders },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof ShoppingActivityError
            ? error.message
            : "Shopping activity is temporarily unavailable.",
      },
      {
        status: error instanceof ShoppingActivityError ? error.status : 503,
        headers: shoppingActivityHeaders,
      },
    );
  }
});
