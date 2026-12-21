import { withAdminApi } from "@/lib/admin-auth";
import { NextResponse } from "next/server";
import {
  ShoppingActivityError,
  readShoppingHistory,
  shoppingActivityHeaders,
} from "@/lib/shopping-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (
  request: Request,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    const { id } = await context.params;
    return NextResponse.json(
      await readShoppingHistory(
        id,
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
