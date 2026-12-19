import "server-only";

import { FulfillmentAdminError, getFulfillmentAdmin } from "@/lib/admin-auth";
import { getRazorpayPaymentContext } from "@/lib/razorpay";
import {
  findGatewayOrder,
  GatewayMismatchError,
  inspectOrderPayments,
  type PaymentExpectation,
} from "@/lib/razorpay-orders";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const PAGE_SIZE = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/;
const COLUMNS = "id,created_at,checkout_expires_at,amount_paise,currency,payment_status,razorpay_order_id,razorpay_payment_id,mode:shipping_address->>paymentMode,key:shipping_address->>paymentKeyId";

type Row = PaymentExpectation & {
  created_at: string;
  checkout_expires_at: string;
  payment_status: "paid" | "pending";
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  mode: string | null;
  key: string | null;
};

async function comparePayment(row: Row) {
  const context = getRazorpayPaymentContext();
  if (row.mode !== context.mode || row.key !== context.keyId) {
    return { status: "wrong_key" } as const;
  }
  const recovered = row.razorpay_order_id ? null : await findGatewayOrder(row);
  const orderId = row.razorpay_order_id ?? recovered?.id;
  if (!orderId) return { status: "missing" } as const;
  const { paymentId, status } = await inspectOrderPayments(row, orderId);
  if (row.payment_status === "paid" &&
      (paymentId !== row.razorpay_payment_id || !["captured", "refunded"].includes(status))) {
    throw new GatewayMismatchError();
  }
  if (recovered?.status === "paid" && !["captured", "refunded"].includes(status)) {
    throw new GatewayMismatchError();
  }
  return { status, orderId, paymentId };
}

async function review(row: Row, now: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gateway = await Promise.race([
    comparePayment(row).catch((error) => ({
      status: error instanceof GatewayMismatchError ? "mismatch" as const : "unavailable" as const,
    })),
    new Promise<{ status: "unavailable" }>((resolve) => {
      timer = setTimeout(() => resolve({ status: "unavailable" }), 5000);
    }),
  ]).finally(() => clearTimeout(timer));
  const paid = row.payment_status === "paid";
  return {
    id: row.id,
    createdAt: row.created_at,
    expiresAt: row.checkout_expires_at,
    expired: !paid && Date.parse(row.checkout_expires_at) <= now,
    paymentStatus: row.payment_status,
    mode: row.mode === "live" || row.mode === "test" ? row.mode : "unknown",
    amountPaise: row.amount_paise,
    currency: row.currency,
    orderId: row.razorpay_order_id,
    paymentId: row.razorpay_payment_id,
    gateway,
    needsReview: !row.razorpay_order_id ||
      (paid ? gateway.status !== "captured" : !["none", "failed"].includes(gateway.status)),
  };
}

/** Both the server-rendered report and JSON endpoint use this authorization
 * boundary. No customer data, key IDs, salts or provider payloads leave it. */
export async function paymentReconciliation({ filter = "pending", cursor, reference }: {
  filter?: string; cursor?: string; reference?: string;
}) {
  try {
    await getFulfillmentAdmin();
    const [time, id, extra] = cursor?.split("|") ?? [];
    if (!["pending", "expired", "unlinked", "paid"].includes(filter) ||
        (cursor && (extra !== undefined || !UUID.test(id) || !TIME.test(time) || !Number.isFinite(Date.parse(time)))) ||
        (reference && !UUID.test(reference) && !/^order_[A-Za-z0-9]{1,64}$/.test(reference))) {
      return { status: 400, error: "Choose a valid page, website order ID or Razorpay order ID." } as const;
    }
    const now = new Date();
    let query = getSupabaseAdminClient().from("website_orders")
      .select(COLUMNS)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .limit(PAGE_SIZE + 1);
    if (reference) {
      query = query.eq(UUID.test(reference) ? "id" : "razorpay_order_id", reference);
    } else {
      query = query.eq("payment_status", filter === "paid" ? "paid" : "pending");
      if (filter === "expired") query = query.lte("checkout_expires_at", now.toISOString());
      if (filter === "unlinked") query = query.is("razorpay_order_id", null);
      // Preserve Postgres microseconds. The ID breaks ties at page boundaries.
      if (cursor) query = query.or(`created_at.lt.${time},and(created_at.eq.${time},id.lt.${id})`);
    }
    const { data, error } = await query;
    if (error || !data) throw new Error();
    const page = (data as Row[]).slice(0, PAGE_SIZE);
    const rows = [];
    for (let i = 0; i < page.length; i += 5) {
      rows.push(...await Promise.all(page.slice(i, i + 5).map(row => review(row, now.getTime()))));
    }
    const last = page[page.length - 1];
    return {
      status: 200,
      report: {
        checkedAt: now.toISOString(),
        rows,
        nextCursor: data.length > PAGE_SIZE ? `${last.created_at}|${last.id}` : null,
      },
    } as const;
  } catch (error) {
    if (error instanceof FulfillmentAdminError) {
      return { status: error.status, error: "Staff access is required to review payments." } as const;
    }
    return { status: 503, error: "The payment report is temporarily unavailable." } as const;
  }
}
