import "server-only";

import { getRazorpay } from "@/lib/razorpay";

export type PaymentExpectation = {
  id: string;
  amount_paise: number;
  currency: string;
};

export class GatewayMismatchError extends Error {
  readonly code = "GATEWAY_MISMATCH";
}

export function validateGatewayOrder(
  expected: PaymentExpectation,
  order: {
    id: string;
    amount: number | string;
    currency: string;
    receipt?: string;
    notes?: { websiteOrderId?: unknown; source?: unknown };
  },
) {
  if (
    typeof order.id !== "string" || !/^order_[A-Za-z0-9]+$/.test(order.id) ||
    order.receipt !== expected.id ||
    order.notes?.websiteOrderId !== expected.id ||
    order.notes?.source !== "beyond-invitation-web" ||
    Number(order.amount) !== expected.amount_paise ||
    order.currency !== expected.currency
  )
    throw new GatewayMismatchError();
}

/** Receipt search can return substring matches. Never guess between candidates. */
export async function findGatewayOrder(expected: PaymentExpectation) {
  const result = await getRazorpay().orders.all({
    receipt: expected.id,
    count: 2,
  });
  if (
    !Array.isArray(result.items) ||
    result.count !== result.items.length ||
    result.count > 1
  ) {
    throw new GatewayMismatchError();
  }
  if (!result.count) return null;
  const order = result.items[0];
  validateGatewayOrder(expected, order);
  return order;
}

/** Used both before reopening checkout and by the read-only staff report. */
export async function inspectOrderPayments(
  expected: PaymentExpectation,
  orderId: string,
) {
  const { items, count } = await getRazorpay().orders.fetchPayments(orderId);
  if (!Array.isArray(items) || count !== items.length)
    throw new GatewayMismatchError();
  const active = items.filter((payment) => {
    if (
      typeof payment.id !== "string" || !/^pay_[A-Za-z0-9]+$/.test(payment.id) ||
      payment.order_id !== orderId ||
      Number(payment.amount) !== expected.amount_paise ||
      payment.currency !== expected.currency ||
      !["created", "failed", "authorized", "captured", "refunded"].includes(
        payment.status,
      ) ||
      (payment.status === "captured" && payment.captured !== true) ||
      (payment.status === "failed" &&
        (payment.captured !== false || Number(payment.amount_refunded ?? 0) !== 0 ||
          payment.refund_status === "partial" || payment.refund_status === "full"))
    )
      throw new GatewayMismatchError();
    return payment.status !== "failed";
  });
  if (active.length > 1) throw new GatewayMismatchError();
  if (!active.length) {
    return { status: count ? "failed" : "none", paymentId: null } as const;
  }
  const payment = active[0];
  const refunded =
    payment.status === "refunded" ||
    payment.refund_status === "partial" ||
    payment.refund_status === "full" ||
    Number(payment.amount_refunded) > 0;
  return {
    status: refunded ? "refunded" : payment.status,
    paymentId: payment.id,
  } as const;
}
