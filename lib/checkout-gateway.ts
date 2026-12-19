import "server-only";

import { getRazorpay } from "@/lib/razorpay";
import {
  findGatewayOrder,
  inspectOrderPayments,
  validateGatewayOrder,
} from "@/lib/razorpay-orders";
import {
  attachRazorpayOrder,
  claimGatewayRetry,
  CheckoutAttemptError,
  ensureCheckoutOpen,
  GATEWAY_RETRY_MS,
  type CheckoutOrder,
} from "@/lib/website-orders";

/** An existing link or a lost provider response must never lead to a blind POST. */
export async function openGatewayOrder(order: CheckoutOrder, created: boolean) {
  let orderId = order.razorpay_order_id;
  let claimedAt = created ? order.created_at : null;
  if (!created && !orderId) {
    claimedAt = await claimGatewayRetry(order);
    const found = await findGatewayOrder(order);
    if (found) {
      orderId = found.id;
      await attachRazorpayOrder(order.id, orderId);
      if (found.status === "paid" || found.amount_paid > 0) throw paymentPending();
    }
  }

  if (orderId) {
    // The gateway may be ahead of our webhook, including an authorization
    // that has not been captured yet. Only failed or absent payments can retry.
    const { status } = await inspectOrderPayments(order, orderId);
    if (status !== "none" && status !== "failed") throw paymentPending();
  } else {
    ensureCheckoutOpen(order);
    // A slow receipt lookup must not outlive the right to submit this order.
    if (!claimedAt || !(Date.now() < Date.parse(claimedAt) + GATEWAY_RETRY_MS)) {
      throw new CheckoutAttemptError(
        "CHECKOUT_IN_PROGRESS",
        "Your checkout is being prepared. Please try again in a minute.",
      );
    }
    const gateway = await getRazorpay().orders.create({
      amount: order.amount_paise,
      currency: order.currency,
      receipt: order.id,
      notes: { source: "beyond-invitation-web", websiteOrderId: order.id },
    });
    validateGatewayOrder(order, gateway);
    if (gateway.status !== "created" || gateway.amount_paid !== 0) throw paymentPending();
    orderId = gateway.id;
    await attachRazorpayOrder(order.id, orderId);
  }
  ensureCheckoutOpen(order);
  return orderId;
}

function paymentPending() {
  return new CheckoutAttemptError(
    "PAYMENT_PENDING",
    "A payment is already associated with this order. Please do not pay again. Contact us to check its status.",
  );
}
