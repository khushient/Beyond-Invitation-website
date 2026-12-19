import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { ResolvedCart } from "@/lib/checkout";
import { getRazorpay, getRazorpayPaymentContext } from "@/lib/razorpay";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkoutToken } from "@/lib/order-tracking-token";
import { isValidDeliveryPlaceId, type ShippingQuote } from "@/lib/shipping";

export interface OrderCustomer {
  name: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  notes: string;
}

type StoredOrder = {
  id: string;
  amount_paise: number;
  currency: string;
};

export class InvalidOrderPaymentError extends Error {}

export class CheckoutAttemptError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 409) {
    super(message);
  }
}

export type CheckoutOrder = StoredOrder & {
  user_id: string | null;
  payment_status: "pending" | "paid";
  razorpay_order_id: string | null;
  checkout_request_hash: string;
  checkout_token_salt: string;
  checkout_expires_at: string;
  created_at: string;
  shipping_address: {
    paymentMode: string;
    paymentKeyId: string;
    trackingTokenHash: string;
    receiptTokenHash: string;
    checkoutRetryAt?: string;
  };
};

const CHECKOUT_COLUMNS = "id,user_id,amount_paise,currency,payment_status,razorpay_order_id,checkout_request_hash,checkout_token_salt,checkout_expires_at,created_at,shipping_address";

export function ensureCheckoutOpen(order: CheckoutOrder) {
  if (order.payment_status !== "pending") {
    throw new CheckoutAttemptError("CHECKOUT_PAID", "This order has already been paid. Please do not pay again.");
  }
  if (!(Date.parse(order.checkout_expires_at) > Date.now())) {
    throw new CheckoutAttemptError("CHECKOUT_EXPIRED", "Checkout expired. Check your payment status before starting a new checkout.", 410);
  }
}

/** Keep the reusable Google place reference, not derived coordinates, in durable order history. */
function shippingQuoteForStorage(quote: ShippingQuote | undefined): ShippingQuote | undefined {
  if (!quote || quote.deliveryPlaceId === undefined) return quote;
  if (quote.service !== "quick" || !isValidDeliveryPlaceId(quote.deliveryPlaceId)) {
    throw new Error("The delivery location reference could not be saved. Please check shipping again.");
  }
  const stored = { ...quote };
  delete stored.deliveryLocation;
  return stored;
}

function storageError(error: { code?: string } | null): Error {
  if (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    error?.code === "PGRST202"
  ) {
    return new Error(
      "Website order storage is not installed. Apply supabase/migrations/20260916_website_orders.sql in the Supabase SQL Editor.",
    );
  }
  return Object.assign(new Error("Website order storage failed."), {
    code: error?.code || "ORDER_NOT_SAVED",
  });
}

/** The unique index arbitrates across processes. A conflict must never mutate
 * the original customer, private links, quoted prices or expiry. */
export async function createWebsiteOrder(args: {
  attemptId: string;
  customer: OrderCustomer;
  cart: ResolvedCart;
  userId: string | null;
  resellerCode?: string;
}) {
  const { customer, cart, attemptId } = args;
  const shippingQuote = shippingQuoteForStorage(cart.shipping);
  const paymentContext = getRazorpayPaymentContext();
  const attemptHash = createHash("sha256").update(attemptId).digest("hex");
  // Quote timestamps and transit estimates change on every refresh.
  const requestHash = createHash("sha256").update(JSON.stringify({
    customer,
    userId: args.userId,
    resellerCode: args.resellerCode ?? null,
    commissionPaise: Math.round(cart.commission * 100),
    paymentContext,
    lines: [...cart.lines].sort((a, b) => a.itemCode.localeCompare(b.itemCode)),
    amountPaise: cart.amountPaise,
    currency: cart.currency,
    shipping: shippingQuote && {
      service: shippingQuote.service ?? "standard",
      place: shippingQuote.deliveryPlaceId,
      courierId: shippingQuote.courierId,
      weightKg: shippingQuote.weightKg,
      amountPaise: shippingQuote.amountPaise,
      subtotalPaise: shippingQuote.subtotalPaise,
    },
  })).digest("hex");
  const salt = randomBytes(32).toString("hex");
  const db = getSupabaseAdminClient();
  const inserted = await db
    .from("website_orders")
    .upsert({
      checkout_attempt_hash: attemptHash,
      checkout_request_hash: requestHash,
      checkout_token_salt: salt,
      user_id: args.userId,
      customer_name: customer.name,
      customer_email: customer.email,
      customer_phone: customer.phone,
      shipping_address: {
        addressLine1: customer.addressLine1,
        addressLine2: customer.addressLine2,
        city: customer.city,
        state: customer.state,
        pincode: customer.pincode,
        country: customer.country,
        paymentMode: paymentContext.mode,
        paymentKeyId: paymentContext.keyId,
        trackingTokenHash: checkoutToken(attemptId, salt, "tracking").hash,
        receiptTokenHash: checkoutToken(attemptId, salt, "receipt").hash,
        // Keep the accepted delivery price and courier alongside its address.
        // Existing JSONB storage preserves this without a schema migration.
        ...(shippingQuote ? { shippingQuote } : {}),
      },
      notes: customer.notes,
      items: cart.lines,
      amount_paise: cart.amountPaise,
      currency: cart.currency,
      reseller_code: args.resellerCode ?? null,
      commission_paise: Math.round(cart.commission * 100),
    }, { onConflict: "checkout_attempt_hash", ignoreDuplicates: true })
    .select(CHECKOUT_COLUMNS)
    .maybeSingle();
  if (inserted.error) throw storageError(inserted.error);
  const { data, error } = inserted.data ? inserted : await db.from("website_orders")
    .select(CHECKOUT_COLUMNS).eq("checkout_attempt_hash", attemptHash).single();
  if (error || !data) throw storageError(error);
  const order = data as CheckoutOrder;
  if (
    order.checkout_request_hash !== requestHash || order.user_id !== args.userId ||
    order.amount_paise !== cart.amountPaise || order.currency !== cart.currency ||
    order.shipping_address.paymentKeyId !== paymentContext.keyId ||
    order.shipping_address.paymentMode !== paymentContext.mode
  ) {
    throw new CheckoutAttemptError("CHECKOUT_CONFLICT", "Your checkout details changed. Review the order before trying again.");
  }
  ensureCheckoutOpen(order);
  const tracking = checkoutToken(attemptId, order.checkout_token_salt, "tracking");
  const receipt = checkoutToken(attemptId, order.checkout_token_salt, "receipt");
  if (tracking.hash !== order.shipping_address.trackingTokenHash ||
      receipt.hash !== order.shipping_address.receiptTokenHash) throw storageError(null);
  return { order, created: !!inserted.data, trackingToken: tracking.token, receiptToken: receipt.token };
}

export const GATEWAY_RETRY_MS = 60_000;

/** Pending address snapshots are immutable except for this retry timestamp.
 * Compare just that field so address data stays out of PostgREST URLs. */
export async function claimGatewayRetry(order: CheckoutOrder) {
  const address = order.shipping_address;
  const lastAttempt = Date.parse(address.checkoutRetryAt ?? order.created_at);
  if (!(Date.now() - lastAttempt >= GATEWAY_RETRY_MS)) return null;
  const now = new Date().toISOString();
  const claim = getSupabaseAdminClient().from("website_orders")
    .update({ shipping_address: { ...address, checkoutRetryAt: now } })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .is("razorpay_order_id", null)
    .gt("checkout_expires_at", now);
  const field = "shipping_address->>checkoutRetryAt";
  const { data, error } = await (address.checkoutRetryAt
    ? claim.eq(field, address.checkoutRetryAt)
    : claim.is(field, null)
  ).select("id").maybeSingle();
  if (error) throw storageError(error);
  return data ? now : null;
}

export async function attachRazorpayOrder(
  websiteOrderId: string,
  razorpayOrderId: string,
) {
  const db = getSupabaseAdminClient();
  const attached = await db
    .from("website_orders")
    .update({ razorpay_order_id: razorpayOrderId })
    .eq("id", websiteOrderId)
    .eq("payment_status", "pending")
    .gt("checkout_expires_at", new Date().toISOString())
    .is("razorpay_order_id", null)
    .select("id")
    .maybeSingle();
  if (attached.error) throw storageError(attached.error);
  if (attached.data) return;
  // A concurrent recovery may already have saved this exact provider ID.
  const { data, error } = await db.from("website_orders").select("id")
    .eq("id", websiteOrderId).eq("razorpay_order_id", razorpayOrderId)
    .eq("payment_status", "pending").gt("checkout_expires_at", new Date().toISOString()).single();
  if (error || !data) throw storageError(error);
}

/** Called only after checkout HMAC or webhook signature verification. */
export async function confirmWebsiteOrderPayment(args: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
}): Promise<{ id: string; paymentStatus: "pending" | "paid" }> {
  const db = getSupabaseAdminClient();
  const { data, error } = await db
    .from("website_orders")
    .select("id, amount_paise, currency")
    .eq("razorpay_order_id", args.razorpayOrderId)
    .single();
  if (error || !data) throw storageError(error);
  const order = data as StoredOrder;

  // A valid checkout signature alone does not prove capture or the amount paid.
  const payment = await getRazorpay().payments.fetch(args.razorpayPaymentId);
  if (
    payment.id !== args.razorpayPaymentId ||
    payment.order_id !== args.razorpayOrderId ||
    Number(payment.amount) !== order.amount_paise ||
    payment.currency !== order.currency ||
    !["authorized", "captured"].includes(payment.status)
  ) {
    throw new InvalidOrderPaymentError(
      "Payment does not match the website order.",
    );
  }

  if (payment.status === "authorized") {
    return { id: order.id, paymentStatus: "pending" };
  }

  // Row locking in the database makes browser/webhook retries safe, including
  // simultaneous deliveries. It also rechecks the amount and payment identity.
  const result = await db.rpc("mark_website_order_paid", {
    p_razorpay_order_id: args.razorpayOrderId,
    p_razorpay_payment_id: args.razorpayPaymentId,
    p_amount_paise: Number(payment.amount),
    p_currency: payment.currency,
  });
  if (result.error || !result.data) throw storageError(result.error);
  return { id: result.data.id, paymentStatus: "paid" };
}
