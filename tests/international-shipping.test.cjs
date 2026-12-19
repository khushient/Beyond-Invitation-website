const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./channels/helper.cjs");

class ShiprocketError extends Error {
  constructor(code, message, httpStatus) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}
class CheckoutValidationError extends Error {}

const cart = {
  lines: [
    {
      itemCode: "CARD01",
      name: "Invitation",
      printName: "Invitation",
      quantity: 2,
      price: 500,
      basePrice: 500,
      weightGrams: 125,
    },
  ],
  amountPaise: 100000,
  currency: "INR",
  commission: 0,
};
const courier = {
  id: 140,
  name: "Example courier",
  rate: 100,
  estimatedDeliveryDays: null,
};
const items = [{ itemCode: "CARD01", quantity: 2 }];
const customer = {
  name: "Test Customer",
  email: "customer@example.test",
  contact: "9999999999",
  addressLine1: "10 Test Street",
  addressLine2: "",
  city: "New Delhi",
  state: "Delhi",
  pincode: "110030",
  notes: "",
};

function backend({ international, domestic } = {}) {
  const calls = {
    international: [],
    domestic: [],
    resolved: [],
    reseller: 0,
    payment: [],
    saved: [],
    attached: [],
    auth: 0,
    gateway: 0,
  };
  const mocks = {
    "next/server": {
      NextResponse: { json: (body, init) => Response.json(body, init) },
    },
    "@/lib/shiprocket": {
      ShiprocketError,
      getShiprocketRates: async (input) => {
        calls.domestic.push(input);
        return domestic ? domestic(input) : { couriers: [courier] };
      },
      getShiprocketInternationalRates: async (input) => {
        calls.international.push(input);
        return international
          ? international(input)
          : { currency: "INR", quoteScope: "country", couriers: [courier] };
      },
      getShiprocketQuickRates: async () => {
        throw new Error("Quick delivery must remain disabled");
      },
    },
    "@/lib/checkout": {
      CheckoutValidationError,
      parseCheckoutItems: (value) => value,
      resolveCartProducts: async (value) => {
        calls.resolved.push(value);
        return cart;
      },
    },
    "@/lib/reseller": {
      getActiveResellerFromCookies: async () => {
        calls.reseller++;
        return null;
      },
    },
    "@/lib/razorpay": {
      getRazorpay: () => {
        calls.gateway++;
        return {
          orders: {
            create: async (input) => {
              calls.payment.push(input);
              return {
                id: "order_test",
                receipt: input.receipt,
                notes: input.notes,
                status: "created",
                amount_paid: 0,
                amount: input.amount,
                currency: input.currency,
              };
            },
          },
        };
      },
      getRazorpayPaymentContext: () => ({
        keyId: "rzp_test_example",
        mode: "test",
      }),
    },
    "@/lib/website-orders": {
      CheckoutAttemptError: class extends Error {},
      GATEWAY_RETRY_MS: 60000,
      ensureCheckoutOpen() {},
      createWebsiteOrder: async (input) => {
        calls.saved.push(input);
        return {
          created: true,
          order: { id: "website-order", created_at: new Date().toISOString(), amount_paise: input.cart.amountPaise, currency: input.cart.currency },
          trackingToken: "tracking-test",
          receiptToken: "receipt-test",
        };
      },
      attachRazorpayOrder: async (...input) => {
        calls.attached.push(input);
      },
    },
    "@/lib/supabase/auth-server": {
      getSupabaseAuthServerClient: async () => {
        calls.auth++;
        return { auth: { getUser: async () => ({ data: { user: null } }) } };
      },
    },
    "@/lib/address-geocoding": {
      AddressGeocodingError: class extends Error {},
    },
    "@/lib/address-geocoding-budget": {
      AddressGeocodingBudgetError: class extends Error {},
    },
  };
  return { calls, load: (file) => load(file, mocks) };
}

function request(body, pathname = "/api/shipping/quote") {
  return new Request(`https://example.test${pathname}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.test",
    },
    body: JSON.stringify(body),
  });
}

test("shipping defaults to India and retains domestic fee, weight and cache behavior", async () => {
  const fixture = backend();
  const { quoteCartShipping } = fixture.load("lib/cart-shipping.ts");
  const quote = await quoteCartShipping(cart, "110030");
  assert.deepEqual(fixture.calls.domestic, [
    { deliveryPincode: "110030", weightKg: 0.25, cod: false },
  ]);
  assert.equal(fixture.calls.international.length, 0);
  assert.equal(quote.country, "IN");
  assert.equal(
    quote.amountPaise,
    15000,
    "retains the domestic INR 50 addition",
  );
  assert.equal(quote.totalPaise, 115000);
  assert.equal(quote.checkoutAvailable, undefined);
  assert.equal(quote.quoteScope, undefined);
  quote.country = "GB";
  const again = await quoteCartShipping(cart, "110030", { country: "India" });
  assert.equal(
    again.country,
    "IN",
    "mutating a returned quote must not poison the cache",
  );
  assert.equal(fixture.calls.domestic.length, 1);
});

test("international alphanumeric postal codes reach only the international adapter", async () => {
  const fixture = backend();
  const { quoteCartShipping } = fixture.load("lib/cart-shipping.ts");
  const quote = await quoteCartShipping(cart, " sw1a  1aa ", {
    country: "United Kingdom",
  });
  assert.deepEqual(fixture.calls.international, [
    {
      deliveryCountryCode: "GB",
      deliveryPostalCode: "SW1A 1AA",
      weightKg: 0.25,
      declaredValueInr: 1000,
    },
  ]);
  assert.equal(fixture.calls.domestic.length, 0);
  assert.equal(quote.pincode, "SW1A 1AA");
  assert.equal(quote.country, "GB");
  assert.equal(quote.quoteScope, "country");
  assert.equal(quote.checkoutAvailable, false);
});

test("identical postal codes in different countries never share cached shipping prices", async () => {
  const fixture = backend({
    international: async ({ deliveryCountryCode }) => ({
      currency: "INR",
      quoteScope: "country",
      couriers: [
        { ...courier, rate: deliveryCountryCode === "US" ? 100 : 200 },
      ],
    }),
  });
  const { quoteCartShipping } = fixture.load("lib/cart-shipping.ts");
  const [us, de] = await Promise.all([
    quoteCartShipping(cart, "10001", { country: "US" }),
    quoteCartShipping(cart, "10001", { country: "DE" }),
  ]);
  assert.equal(us.amountPaise, 15000);
  assert.equal(de.amountPaise, 25000);
  await quoteCartShipping(cart, "10001", { country: "USA" });
  assert.deepEqual(
    fixture.calls.international
      .map((value) => value.deliveryCountryCode)
      .sort(),
    ["DE", "US"],
  );
});

test("unknown international currency fails closed and does not populate the quote cache", async () => {
  const fixture = backend({
    international: async () => ({
      currency: null,
      quoteScope: "country",
      couriers: [courier],
    }),
  });
  const { quoteCartShipping } = fixture.load("lib/cart-shipping.ts");
  for (let attempt = 0; attempt < 2; attempt++)
    await assert.rejects(
      () => quoteCartShipping(cart, "10001", { country: "US" }),
      { code: "INTERNATIONAL_RATE_UNVERIFIED", status: 422 },
    );
  assert.equal(fixture.calls.international.length, 2);
  assert.equal(fixture.calls.domestic.length, 0);
});

test("international no-service response maps to a safe customer error", async () => {
  const fixture = backend({
    international: async () => {
      throw new ShiprocketError(
        "INTERNATIONAL_UNSERVICEABLE",
        "private-provider-detail",
        400,
      );
    },
  });
  const { POST } = fixture.load("app/api/shipping/quote/route.ts");
  const response = await POST(
    request({ country: "GB", pincode: "SW1A 1AA", items }),
  );
  const result = await response.json();
  assert.equal(response.status, 422);
  assert.equal(result.code, "INTERNATIONAL_UNSERVICEABLE");
  assert.match(result.error, /International shipping rates.*unavailable/);
  assert.ok(!result.error.includes("private-provider-detail"));
});

test("shipping API rejects invalid country/postal codes before catalogue/provider lookups", async () => {
  const fixture = backend();
  const { POST } = fixture.load("app/api/shipping/quote/route.ts");
  for (const [body, code] of [
    [{ country: "Atlantis", pincode: "10001" }, "INVALID_COUNTRY"],
    [{ country: 123, pincode: "110030" }, "INVALID_COUNTRY"],
    [{ country: "US", pincode: "ABC123" }, "INVALID_PINCODE"],
    [{ country: "GB", pincode: "123456" }, "INVALID_PINCODE"],
    [{ country: "IN", pincode: "012345" }, "INVALID_PINCODE"],
  ]) {
    const response = await POST(request({ ...body, items }));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, code);
  }
  assert.equal(fixture.calls.resolved.length, 0);
  assert.equal(fixture.calls.reseller, 0);
  assert.equal(
    fixture.calls.international.length + fixture.calls.domestic.length,
    0,
  );
});

test("shipping API returns explicitly non-payable country estimates and supports blank postal destinations", async () => {
  const fixture = backend();
  const { POST } = fixture.load("app/api/shipping/quote/route.ts");
  for (const [country, pincode] of [
    ["CA", "k1a 0b1"],
    ["AE", ""],
  ]) {
    const response = await POST(request({ country, pincode, items }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const { quote } = await response.json();
    assert.equal(quote.country, country);
    assert.equal(quote.pincode, pincode.toUpperCase());
    assert.equal(quote.quoteScope, "country");
    assert.equal(quote.checkoutAvailable, false);
  }
  assert.equal(fixture.calls.domestic.length, 0);
});

test("Razorpay rejects international addresses before catalogue, authentication, storage or payment", async () => {
  const fixture = backend();
  const { POST } = fixture.load("app/api/razorpay/order/route.ts");
  for (const [country, pincode] of [
    ["GB", "SW1A 1AA"],
    ["United States", "02108"],
    ["AE", ""],
  ]) {
    const response = await POST(
      request(
        {
          customer: { ...customer, country, pincode, state: "" },
          items,
          expectedAmountPaise: 115000,
          expectedShippingAmountPaise: 15000,
        },
        "/api/razorpay/order",
      ),
    );
    assert.equal(response.status, 422);
    assert.equal(
      (await response.json()).code,
      "INTERNATIONAL_CHECKOUT_UNAVAILABLE",
    );
  }
  assert.deepEqual(fixture.calls, {
    international: [],
    domestic: [],
    resolved: [],
    reseller: 0,
    payment: [],
    saved: [],
    attached: [],
    auth: 0,
    gateway: 0,
  });
});

test("Razorpay still resolves and rechecks Indian orders before creating matching payment and saved totals", async () => {
  const fixture = backend();
  const { POST } = fixture.load("app/api/razorpay/order/route.ts");
  for (const country of [undefined, "IN", "India"]) {
    const response = await POST(
      request(
        {
          checkoutAttemptId: require("node:crypto").randomBytes(32).toString("hex"),
          customer: { ...customer, country },
          items,
          expectedAmountPaise: 115000,
          expectedShippingAmountPaise: 15000,
        },
        "/api/razorpay/order",
      ),
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.amount, 115000);
    assert.equal(body.currency, "INR");
    assert.equal(body.shipping.country, "IN");
  }
  assert.equal(
    fixture.calls.domestic.length,
    3,
    "payment must refresh each quote",
  );
  assert.equal(fixture.calls.international.length, 0);
  assert.equal(fixture.calls.payment.length, 3);
  assert.equal(fixture.calls.saved.length, 3);
  for (const saved of fixture.calls.saved) {
    assert.equal(saved.customer.country, "India");
    assert.equal(saved.cart.amountPaise, 115000);
    assert.equal(saved.cart.shipping.amountPaise, 15000);
  }
});

test("Razorpay invalid country and foreign postal formats fail validation without starting payment", async () => {
  const fixture = backend();
  const { POST } = fixture.load("app/api/razorpay/order/route.ts");
  for (const [country, pincode] of [
    ["Atlantis", "110030"],
    [123, "700001"],
    [{}, "700001"],
    [[], "700001"],
    ["US", "SW1A 1AA"],
    ["CA", "123456"],
  ]) {
    const response = await POST(
      request(
        {
          customer: { ...customer, country, pincode },
          items,
          expectedAmountPaise: 115000,
          expectedShippingAmountPaise: 15000,
        },
        "/api/razorpay/order",
      ),
    );
    assert.equal(response.status, 400);
  }
  assert.equal(fixture.calls.resolved.length, 0);
  assert.equal(fixture.calls.gateway, 0);
  assert.equal(fixture.calls.saved.length, 0);
});
