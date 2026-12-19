import { NextResponse, type NextRequest } from "next/server";
import { getRazorpay, getRazorpayPaymentContext } from "@/lib/razorpay";
import { CheckoutValidationError, resolveCartProducts } from "@/lib/checkout";
import { quoteCartShipping, ShippingQuoteError } from "@/lib/cart-shipping";
import { isValidDeliveryPlaceId } from "@/lib/shipping";
import {
  getDeliveryCountry,
  isValidPostalCode,
  normalizePostalCode,
  postalCodeError,
} from "@/lib/postal-address";
import {
  AddressGeocodingError,
  lookupDeliveryPlace,
} from "@/lib/address-geocoding";
import {
  AddressGeocodingBudgetError,
  claimAddressGeocodingBudget,
} from "@/lib/address-geocoding-budget";
import {
  CheckoutAttemptError,
  createWebsiteOrder,
  GATEWAY_RETRY_MS,
  type OrderCustomer,
} from "@/lib/website-orders";
import { openGatewayOrder } from "@/lib/checkout-gateway";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { getActiveResellerFromCookies } from "@/lib/reseller";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function logCheckoutFailure(stage: string, error: unknown) {
  const detail =
    error && typeof error === "object"
      ? (error as {
          code?: unknown;
          statusCode?: unknown;
          error?: { code?: unknown };
        })
      : {};
  const code = detail.code ?? detail.error?.code;
  // Provider errors can include request headers or customer data. Log only
  // the failing operation and machine-readable diagnostics, never the payload.
  console.error("Checkout failed", {
    stage,
    code:
      typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code)
        ? code
        : "UNKNOWN",
    ...(typeof detail.statusCode === "number"
      ? { statusCode: detail.statusCode }
      : {}),
  });
}

function safeTrim(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeCustomer(input: unknown): OrderCustomer {
  const customer =
    input && typeof input === "object"
      ? (input as Record<string, unknown>)
      : {};
  const country = getDeliveryCountry(
    customer.country == null ||
      (typeof customer.country === "string" && !customer.country.trim())
      ? "IN"
      : customer.country,
  );

  return {
    name: safeTrim(customer.name),
    email: safeTrim(customer.email).toLowerCase(),
    phone: safeTrim(customer.contact || customer.phone),
    addressLine1: safeTrim(customer.addressLine1),
    addressLine2: safeTrim(customer.addressLine2),
    city: safeTrim(customer.city),
    state: safeTrim(customer.state),
    pincode: normalizePostalCode(
      safeTrim(customer.pincode),
      country?.code ?? "IN",
    ),
    country: country?.name ?? safeTrim(customer.country),
    notes: safeTrim(customer.notes),
  };
}

function validateCustomer(customer: OrderCustomer) {
  if (!customer.name) return "Customer name is required.";
  if (!customer.phone) return "Mobile number is required.";
  if (!customer.email) return "Email address is required.";
  if (!customer.addressLine1) return "Address line 1 is required.";
  if (!customer.city) return "City is required.";
  const country = getDeliveryCountry(customer.country);
  if (!country) return "Choose a valid delivery country.";
  if (country.code === "IN" && !customer.state) return "State is required.";
  if (!isValidPostalCode(customer.pincode, country.code))
    return postalCodeError(country.code);

  if (!/^\S+@\S+\.\S+$/.test(customer.email)) {
    return "Valid email address is required.";
  }

  if (
    customer.name.length > 200 ||
    customer.email.length > 254 ||
    customer.phone.length > 40
  ) {
    return "Customer contact details are too long.";
  }
  if (
    customer.notes.length > 2000 ||
    [
      customer.addressLine1,
      customer.addressLine2,
      customer.city,
      customer.state,
      customer.pincode,
      customer.country,
    ].some((value) => value.length > 500)
  ) {
    return "Address or order notes are too long.";
  }

  return "";
}

export async function POST(request: NextRequest) {
  let stage = "request_validation";
  try {
    const body = await request.json().catch(() => ({}));

    if (body?.service === "quick") {
      return NextResponse.json(
        {
          error:
            "Shiprocket Quick is no longer available. Refresh the page to continue with standard delivery.",
          code: "DELIVERY_SERVICE_UNAVAILABLE",
        },
        { status: 400 },
      );
    }

    const customer = normalizeCustomer(body?.customer);
    const validationError = validateCustomer(customer);

    if (validationError) {
      return NextResponse.json(
        {
          error: validationError,
        },
        {
          status: 400,
        },
      );
    }

    // Country-level international rates do not validate the final destination,
    // and the existing fulfillment integration only books domestic shipments.
    // Do not create a payment order until export fulfillment is supported.
    if (getDeliveryCountry(customer.country)?.code !== "IN") {
      return NextResponse.json(
        {
          error:
            "International shipping needs confirmation before payment. Please contact us to arrange delivery.",
          code: "INTERNATIONAL_CHECKOUT_UNAVAILABLE",
        },
        { status: 422 },
      );
    }

    if (
      !Array.isArray(body?.items) ||
      body.items.length < 1 ||
      body.items.length > 100 ||
      body.items.some((item: unknown) => !item || typeof item !== "object")
    ) {
      return NextResponse.json(
        { error: "Provide between 1 and 100 cart items." },
        { status: 400 },
      );
    }

    if (
      !Number.isSafeInteger(body.expectedAmountPaise) ||
      body.expectedAmountPaise < 100 ||
      !Number.isSafeInteger(body.expectedShippingAmountPaise) ||
      body.expectedShippingAmountPaise < 0
    ) {
      return NextResponse.json(
        {
          error:
            "Please calculate shipping and review your total before paying.",
        },
        { status: 400 },
      );
    }

    const attemptId = body.checkoutAttemptId;
    if (typeof attemptId !== "string" || !/^[a-f0-9]{64}$/.test(attemptId)) {
      return NextResponse.json(
        { error: "Refresh the page to start checkout.", code: "INVALID_CHECKOUT_ATTEMPT" },
        { status: 400 },
      );
    }

    stage = "cart_resolution";
    const reseller = await getActiveResellerFromCookies();
    const products = await resolveCartProducts(body.items, reseller);
    let deliveryLocation = body.deliveryLocation;
    let deliveryPlaceId: string | undefined;
    if (body.service === "quick") {
      if (!isValidDeliveryPlaceId(body.deliveryPlaceId)) {
        return NextResponse.json(
          {
            error: "Please locate your delivery address again before paying.",
            code: "DELIVERY_LOCATION_REQUIRED",
          },
          { status: 400 },
        );
      }
      // Revalidate the provider reference against the actual checkout address.
      // Browser coordinates and a place ID must not be allowed to point at different destinations.
      claimAddressGeocodingBudget(request);
      const destination = await lookupDeliveryPlace(
        body.deliveryPlaceId,
        customer,
      );
      if (
        destination.status !== "matched" ||
        !destination.location ||
        !destination.placeId
      ) {
        return NextResponse.json(
          {
            error:
              "Your delivery location needs to be checked again. Review your address before paying.",
            code: "DELIVERY_LOCATION_CHANGED",
          },
          { status: 409 },
        );
      }
      deliveryLocation = destination.location;
      deliveryPlaceId = destination.placeId;
    }
    // Recheck with Shiprocket before taking any payment. Never accept a fee,
    // product weight, courier or total supplied by the browser as authoritative.
    stage = "shipping_quote";
    const shipping = await quoteCartShipping(products, customer.pincode, {
      refresh: true,
      country: customer.country,
      ...(body.service !== undefined ? { service: body.service } : {}),
      ...(deliveryLocation !== undefined ? { deliveryLocation } : {}),
      ...(deliveryPlaceId ? { deliveryPlaceId } : {}),
    });
    if (
      body.expectedAmountPaise !== shipping.totalPaise ||
      body.expectedShippingAmountPaise !== shipping.amountPaise
    ) {
      return NextResponse.json(
        {
          error:
            "Your order total has changed. Please review the updated shipping fee and total, then pay again.",
          code: "QUOTE_CHANGED",
          quote: shipping,
        },
        { status: 409 },
      );
    }
    const cart = { ...products, amountPaise: shipping.totalPaise, shipping };
    const { lines, amountPaise, currency } = cart;

    if (
      lines.length === 0 ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise < 100 ||
      amountPaise > 2147483647
    ) {
      return NextResponse.json(
        {
          error: "Cart total is outside the supported payment amount.",
        },
        {
          status: 400,
        },
      );
    }

    stage = "payment_configuration";
    getRazorpay(); // Validate credentials before claiming the attempt.
    const { keyId } = getRazorpayPaymentContext();
    stage = "customer_identity";
    const auth = await getSupabaseAuthServerClient();
    const {
      data: { user },
    } = await auth.auth.getUser();

    stage = "order_storage";
    const { order, created, trackingToken, receiptToken } = await createWebsiteOrder({
      attemptId,
      customer,
      cart,
      // Verified Auth identity only. Never trust an email or a supplied user_id.
      userId: user?.id ?? null,
      resellerCode: reseller?.code,
    });
    stage = created ? "razorpay_order_creation" : "razorpay_order_recovery";
    const orderId = await openGatewayOrder(order, created);

    return NextResponse.json(
      {
        websiteOrderId: order.id,
        trackingToken,
        receiptToken,
        orderId,
        amount: amountPaise,
        currency,
        keyId,
        shipping,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  } catch (err) {
    if (err instanceof CheckoutAttemptError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        {
          status: err.status,
          headers: {
            "Cache-Control": "private, no-store",
            ...(err.code === "CHECKOUT_IN_PROGRESS" ? { "Retry-After": String(GATEWAY_RETRY_MS / 1000) } : {}),
          },
        },
      );
    }
    if (
      err instanceof AddressGeocodingError ||
      err instanceof AddressGeocodingBudgetError
    ) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof ShippingQuoteError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof CheckoutValidationError) {
      return NextResponse.json(
        { error: err.message, code: "INVALID_CART" },
        { status: 400 },
      );
    }

    logCheckoutFailure(stage, err);
    return NextResponse.json(
      {
        error: "Checkout is temporarily unavailable. Please try again later.",
      },
      {
        status: 503,
      },
    );
  }
}
