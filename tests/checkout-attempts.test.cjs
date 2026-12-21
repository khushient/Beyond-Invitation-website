const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const { load, root } = require("./channels/helper.cjs");

const customer = {
  name: "Test customer", email: "customer@example.test", contact: "9999999999",
  addressLine1: "1 Test Street", city: "Kolkata", state: "West Bengal", pincode: "700001",
};
const cart = [{ itemCode: "A", quantity: 2 }, { itemCode: "B", quantity: 1 }];
const payment = (status, overrides) => ({
  id: "pay_test", order_id: "order_test", amount: 35000, currency: "INR",
  status, captured: status === "captured", amount_refunded: 0, ...overrides,
});
const collection = (items) => ({ count: items.length, items });

function setup() {
  const h = {
    keyId: "rzp_test_Example", user: null, reseller: null, created: [], gateway: [], payments: [],
    queries: [], rows: [], rpc: [], attempt: randomBytes(32).toString("hex"),
  };
  // Run the installed Supabase query builder against an in-memory PostgREST fixture.
  const db = createClient("https://example.test", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      const { pathname, searchParams: params } = new URL(url);
      const headers = new Headers(init.headers);
      const body = init.body && JSON.parse(init.body);
      h.queries.push({ method: init.method, params, headers });
      if (h.storageError) return Response.json({ code: "42501" }, { status: 403 });
      if (pathname.endsWith("/rpc/mark_website_order_paid")) {
        h.rpc.push(body);
        return Response.json({ id: h.rows[0].id });
      }
      if (init.method === "POST") {
        if (h.rows.some(row => row.checkout_attempt_hash === body.checkout_attempt_hash)) return Response.json([]);
        const row = { ...body, id: randomUUID(), created_at: new Date().toISOString(),
          payment_status: "pending", razorpay_order_id: null, razorpay_payment_id: null,
          checkout_expires_at: new Date(Date.now() + 86400000).toISOString() };
        h.rows.push(row);
        return Response.json([row]);
      }
      let matches = h.rows.filter(row => Array.from(params).every(([key, value]) => {
        const actual = key === "shipping_address->>checkoutRetryAt"
          ? row.shipping_address.checkoutRetryAt ?? null : row[key];
        if (value.startsWith("eq.")) return value.slice(3) === (typeof actual === "object" ? JSON.stringify(actual) : actual);
        if (value === "is.null") return actual === null;
        if (value.startsWith("gt.")) return actual > value.slice(3);
        if (value.startsWith("lte.")) return actual <= value.slice(4);
        return true;
      }));
      if (init.method === "PATCH") {
        if (h.failLink && body.razorpay_order_id) return Response.json({ code: "STORAGE" }, { status: 400 });
        for (const row of matches) Object.assign(row, body);
      }
      if (params.has("limit")) matches = matches.slice(0, Number(params.get("limit")));
      return Response.json(headers.get("accept")?.includes("object") ? matches[0] : matches);
    } },
  });
  const gateway = {
    orders: {
      create: async input => {
        h.created.push(input);
        if (h.beforeCreate) await h.beforeCreate();
        const order = { ...input, id: "order_test", status: "created", amount_paid: 0 };
        h.gateway.push(order);
        if (h.lostResponse) throw new Error("sensitive provider error");
        return order;
      },
      all: async ({ receipt }) => {
        if (h.lookupError) throw new Error("private gateway response");
        return collection(h.gateway.filter(order => order.receipt.includes(receipt)));
      },
      fetchPayments: async id => h.readPayments ? h.readPayments(id) : collection(h.payments),
    },
    payments: { fetch: async () => h.payments[0] },
  };
  h.mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => db },
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
    }) },
    "@/lib/reseller": { getActiveResellerFromCookies: async () => h.reseller },
    "@/lib/checkout": {
      CheckoutValidationError: class extends Error {},
      resolveCartProducts: async items => ({
        lines: items.map(item => ({ ...item, name: "Card", price: 100, basePrice: 100 })),
        amountPaise: 30000, currency: "INR", commission: 0,
      }),
    },
    "@/lib/cart-shipping": {
      ShippingQuoteError: class extends Error {},
      quoteCartShipping: async () => ({ totalPaise: 35000, amountPaise: 5000, subtotalPaise: 30000,
        courierId: 123, weightKg: 2, expiresAt: Date.now() + 60000 }),
    },
    "@/lib/address-geocoding": { AddressGeocodingError: class extends Error {} },
    "@/lib/address-geocoding-budget": { AddressGeocodingBudgetError: class extends Error {} },
    "@/lib/razorpay": {
      getRazorpayPaymentContext: () => ({ keyId: h.keyId, mode: "test" }),
      getRazorpay: () => gateway,
      verifyWebhookSignature: () => true,
    },
  };
  h.start = async (overrides = {}) => {
    // New module cache per request to model separate server instances.
    const { POST } = load("app/api/razorpay/order/route.ts", h.mocks);
    const response = await POST(new Request("https://example.test/api/razorpay/order", {
      method: "POST", body: JSON.stringify({ customer, items: cart, expectedAmountPaise: 35000,
        expectedShippingAmountPaise: 5000, checkoutAttemptId: h.attempt, ...overrides }),
    }));
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  h.report = async (params = "") => {
    const { GET } = load("app/api/admin/orders/reconciliation/route.ts", h.mocks);
    const response = await GET(new Request("https://example.test/api/admin/orders/reconciliation" + params));
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  return h;
}

test("checkout requires a random attempt ID before storage or gateway calls", async () => {
  const h = setup();
  for (const checkoutAttemptId of [undefined, "", "not-an-id", "a".repeat(65), ["b".repeat(64)]]) {
    assert.equal((await h.start({ checkoutAttemptId })).status, 400);
  }
  assert.equal(h.queries.length, 0);
  assert.equal(h.created.length, 0);
});

test("concurrent requests create once, then recover identical private links across instances", async () => {
  const h = setup();
  let release, notify;
  const entered = new Promise(resolve => { notify = resolve; });
  const resume = new Promise(resolve => { release = resolve; });
  h.beforeCreate = async () => { notify(); await resume; };
  const first = h.start();
  await entered;
  const duplicate = await h.start();
  release();
  assert.equal(duplicate.body.code, "CHECKOUT_IN_PROGRESS");
  assert.equal(duplicate.headers.get("retry-after"), "60");
  const { body, headers } = await first;
  assert.equal(headers.get("cache-control"), "private, no-store");
  assert.equal(h.queries[0].params.get("on_conflict"), "checkout_attempt_hash");
  assert.match(h.queries[0].headers.get("prefer"), /resolution=ignore-duplicates/);
  assert.equal(h.rows[0].user_id, null);
  assert.equal(h.created[0].receipt, body.websiteOrderId);
  assert.notEqual(body.trackingToken, body.receiptToken);
  const { verifyOrderTrackingToken } = load("lib/order-tracking-token.ts");
  const address = h.rows[0].shipping_address;
  assert.ok(verifyOrderTrackingToken(body.receiptToken, address.receiptTokenHash));
  assert.ok(verifyOrderTrackingToken(body.trackingToken, address.trackingTokenHash));
  assert.ok(!verifyOrderTrackingToken(body.trackingToken, address.receiptTokenHash));
  for (const secret of [h.attempt, body.trackingToken, body.receiptToken]) {
    assert.ok(!JSON.stringify([h.rows, h.created]).includes(secret));
  }
  const again = await h.start({ items: [...cart].reverse(), customer: { ...customer, email: customer.email.toUpperCase() } });
  assert.equal(again.status, 200);
  for (const field of ["orderId", "websiteOrderId", "receiptToken", "trackingToken"]) {
    assert.equal(again.body[field], body[field]);
  }
  assert.equal(h.created.length, 1);
  assert.equal(h.rows.length, 1);
});

test("reusing an ID with changed data, identity, reseller or credentials fails closed", async () => {
  const h = setup();
  h.user = { id: randomUUID() };
  const original = await h.start({ user_id: "forged" });
  assert.equal(original.status, 200);
  assert.equal(h.rows[0].user_id, h.user.id);
  const check = async changes => {
    const { status, body } = await h.start(changes);
    assert.equal(status, 409);
    assert.equal(body.code, "CHECKOUT_CONFLICT");
    assert.ok(!body.receiptToken && !body.orderId);
  };
  await check({ customer: { ...customer, notes: "different" } });
  await check({ items: [{ itemCode: "X", quantity: 3 }] });
  h.reseller = { code: "CODE" };
  await check();
  h.reseller = null;
  h.keyId = "rzp_test_Other";
  await check();
  h.keyId = "rzp_test_Example";
  h.user = null;
  await check();
  assert.equal(h.rows.length, 1);
  assert.equal(h.created.length, 1);
});

test("lost provider responses and failed link writes recover only the exact receipt", async () => {
  for (const scenario of ["lostResponse", "failLink"]) {
    const h = setup();
    h[scenario] = true;
    assert.equal((await h.start()).status, 503);
    assert.equal(h.rows[0].razorpay_order_id, null);
    h[scenario] = false;
    const found = h.gateway[0];
    h.gateway = [{ ...found, receipt: found.receipt + "x" }];
    assert.equal((await h.start()).status, 503);
    h.gateway = [found, found];
    assert.equal((await h.start()).status, 503);
    assert.equal(h.rows[0].razorpay_order_id, null);
    h.gateway = [found];
    assert.equal((await h.start()).body.orderId, found.id);
    assert.equal(h.rows[0].razorpay_order_id, found.id);
    assert.equal(h.created.length, 1);
  }
});

test("only one retry can claim an abandoned insert, and a failed receipt lookup blocks creation", async () => {
  const h = setup();
  h.storageError = true;
  assert.equal((await h.start()).status, 503);
  assert.equal(h.created.length, 0);
  h.storageError = false;
  h.beforeCreate = () => { throw new Error("network unavailable"); };
  assert.equal((await h.start()).status, 503);
  h.beforeCreate = null;
  h.rows[0].created_at = new Date(Date.now() - 120000).toISOString();
  h.lookupError = true;
  assert.equal((await h.start()).status, 503);
  assert.equal(h.created.length, 1);
  h.lookupError = false;
  h.rows[0].shipping_address.checkoutRetryAt = h.rows[0].created_at;
  const results = await Promise.all([h.start(), h.start()]);
  assert.ok(results.some(r => r.status === 200));
  assert.equal(h.created.length, 2);
  assert.equal(h.created[0].receipt, h.created[1].receipt);
  assert.equal(h.rows.length, 1);
});

test("only absent or failed payments can reopen, even while webhook delivery is pending", async () => {
  const h = setup();
  await h.start();
  h.payments = [payment("failed")];
  assert.equal((await h.start()).status, 200);
  for (const status of ["authorized", "captured", "created", "refunded"]) {
    h.payments = [payment(status)];
    assert.equal((await h.start()).body.code, "PAYMENT_PENDING");
  }
  h.payments = [payment("failed", { order_id: "order_other" })];
  assert.equal((await h.start()).status, 503);
  h.rows[0].payment_status = "paid";
  assert.equal((await h.start()).body.code, "CHECKOUT_PAID");
  assert.equal(h.created.length, 1);
  assert.equal(h.rpc.length, 0);
});

test("expiry closes initiation while the verified webhook still confirms a late capture", async () => {
  const h = setup();
  await h.start();
  h.rows[0].checkout_expires_at = new Date().toISOString();
  const expired = await h.start();
  assert.equal(expired.status, 410);
  assert.equal(expired.body.code, "CHECKOUT_EXPIRED");
  assert.equal(h.created.length, 1);
  h.payments = [payment("captured")];
  const { POST } = load("app/api/razorpay/webhook/route.ts", h.mocks);
  const res = await POST(new Request("https://example.test/api/razorpay/webhook", {
    method: "POST", body: JSON.stringify({ event: "payment.captured", payload: { payment: { entity: h.payments[0] } } }),
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(h.rpc, [{ p_razorpay_order_id: "order_test", p_razorpay_payment_id: "pay_test",
    p_amount_paise: 35000, p_currency: "INR" }]);
});

const staff = { id: randomUUID(), app_metadata: { role: "admin" } };
function reportRow(number, changes) {
  return {
    id: randomUUID(), payment_status: "pending", razorpay_order_id: "order_" + number,
    created_at: "2026-01-01T12:00:00.123456+00:00", checkout_expires_at: "2026-01-02T12:00:00.123456+00:00",
    razorpay_payment_id: null, amount_paise: 35000, currency: "INR",
    mode: "test", key: "rzp_test_Example", customer_email: "private@example.test",
    checkout_token_salt: "private-salt", ...changes,
  };
}

test("staff authorization and strict report parameters precede order and payment reads", async () => {
  const h = setup();
  const guest = await h.report();
  assert.equal(guest.status, 401);
  assert.equal(guest.headers.get("cache-control"), "private, no-store");
  h.user = { id: randomUUID(), user_metadata: { role: "admin" } };
  assert.equal((await h.report()).status, 403);
  h.user = staff;
  for (const param of ["?cursor=invalid", "?filter=all", "?reference=order_a,or(...)"]) {
    assert.equal((await h.report(param)).status, 400);
  }
  assert.equal(h.queries.length, 0);
});

test("report compares pending, expired and paid orders without exposing secrets or writing", async () => {
  const h = setup();
  h.user = staff;
  const missing = reportRow(9, { razorpay_order_id: null });
  h.rows = [
    ...Array.from({ length: 7 }, (_, i) => reportRow(i)),
    reportRow(7, { mode: "live" }), reportRow(8, { razorpay_order_id: null }), missing,
    reportRow(10), reportRow(11, { payment_status: "paid", razorpay_payment_id: "pay_test" }),
  ];
  h.gateway = [{ id: "order_found", amount: 35000, currency: "INR", receipt: missing.id,
    status: "created", notes: { source: "beyond-invitation-web", websiteOrderId: missing.id } }];
  const reads = [];
  h.readPayments = async id => {
    reads.push(id);
    if (id === "order_6") throw new Error("private provider diagnostics");
    if (id === "order_0" || id === "order_found") return collection([]);
    const status = { order_1: "failed", order_2: "authorized" }[id] || "captured";
    return collection([payment(status, { order_id: id, email: "private",
      amount: id === "order_4" ? 12 : 35000, amount_refunded: id === "order_5" ? 1 : 0 })]);
  };
  const { status, body } = await h.report("?filter=expired");
  assert.equal(status, 200);
  assert.deepEqual(body.rows.map(r => r.gateway.status),
    ["none", "failed", "authorized", "captured", "mismatch", "refunded", "unavailable", "wrong_key", "missing", "none"]);
  assert.ok(body.rows.every(r => r.expired));
  assert.ok(body.rows.filter(r => r.needsReview).length === 8);
  assert.equal(body.rows[9].gateway.orderId, "order_found");
  assert.equal(body.rows[9].orderId, null);
  assert.ok(!reads.includes("order_7") && !reads.includes("order_10"));
  assert.doesNotMatch(JSON.stringify(body), /private|rzp_test|salt|customer|email/);
  assert.equal(body.nextCursor, missing.created_at + "|" + missing.id);
  assert.equal(h.queries[0].params.get("limit"), "11");
  assert.match(h.queries[0].params.get("checkout_expires_at"), /^lte\./);
  await h.report("?cursor=" + encodeURIComponent(body.nextCursor));
  assert.ok(h.queries[1].params.get("or").includes("created_at.eq." + missing.created_at + ",id.lt." + missing.id));
  const paid = await h.report("?filter=paid");
  assert.equal(paid.body.rows.length, 1);
  assert.equal(paid.body.rows[0].expired, false);
  assert.equal(paid.body.rows[0].needsReview, false);
  h.rows[11].razorpay_payment_id = "pay_other";
  const different = await h.report("?reference=order_11");
  assert.equal(different.body.rows[0].gateway.status, "mismatch");
  assert.equal((await h.report("?filter=unlinked")).body.rows.length, 2);
  assert.ok(h.queries.every(q => q.method === "GET"));
  assert.equal(h.created.length, 0);
  assert.equal(h.rpc.length, 0);
});

test("browser IDs survive module reload and storage restrictions, and rotate after success or edits", async () => {
  const values = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key),
  } });
  try {
    const get = () => load("lib/checkout-attempt.ts").checkoutAttempt;
    const payload = JSON.stringify(customer);
    const a = await get()(payload);
    const b = await get()(payload);
    assert.match(a.id, /^[a-f0-9]{64}$/);
    assert.equal(a.id, b.id);
    assert.notEqual(a.id, (await get()(payload + "changed")).id);
    assert.doesNotMatch(JSON.stringify([...values]), /customer|example|Kolkata/);
    b.clear();
    const next = await get()(payload);
    assert.notEqual(next.id, a.id);
    a.clear();
    assert.equal((await get()(payload)).id, next.id);
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("disabled"); } });
    const fallback = get();
    const id = await fallback(payload);
    assert.equal((await fallback(payload)).id, id.id);
    id.clear();
    assert.notEqual((await fallback(payload)).id, id.id);
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete globalThis.sessionStorage;
  }
});

test("the report page shows staff the payment discrepancy and withholds it from guests", async () => {
  const h = setup();
  const { renderToStaticMarkup } = require("react-dom/server");
  const { createElement } = require("react");
  h.rows = [reportRow(1, { razorpay_order_id: "order_test" })];
  h.payments = [payment("captured")];
  const page = load("app/admin/orders/reconciliation/page.tsx", {
    ...h.mocks,
    "next/link": ({ children }) => createElement("a", null, children),
    "@/components/admin/OrderShippingDashboard": { OrderShell: ({ children }) => children },
  }).default;
  const render = async () => renderToStaticMarkup(await page({ searchParams: Promise.resolve({}) }));
  await assert.rejects(render(), error => error.digest.includes("/sign-in?next=%2Fadmin%2Forders%2Freconciliation"));
  assert.equal(h.queries.length, 0);
  h.user = { id: randomUUID(), app_metadata: {} };
  const denied = await render();
  assert.match(denied, /Access Denied/);
  assert.doesNotMatch(denied, /pay_test|order_test/);
  h.user = staff;
  const html = await render();
  assert.match(html, /Captured/);
  assert.match(html, /pay_test/);
  assert.match(html, /1 of 1/);
  assert.doesNotMatch(html, /private|rzp_test/);
});

test("My Account uses saved expiry for pending checkouts and preserves paid orders", async () => {
  const h = setup();
  const { fetchRecentWebsiteOrders } = load("lib/account.ts", { "@/lib/catalog": {} });
  const user = randomUUID();
  const old = reportRow(1, { user_id: user });
  const recent = new Date(Date.now() + 86400000).toISOString();
  h.rows.push(old, reportRow(2, { user_id: user, checkout_expires_at: recent }),
    reportRow(3, { user_id: user, payment_status: "paid" }));
  const rows = await fetchRecentWebsiteOrders(h.mocks["@/lib/supabase/admin"].getSupabaseAdminClient(), user);
  assert.deepEqual(rows.map(row => row.id), [h.rows[1].id, h.rows[2].id]);
  assert.match(h.queries[0].params.get("or"), /checkout_expires_at\.gt\./);
});

// Same optional, isolated Postgres setup as the enquiry guard migration test.
test("Postgres backfills legacy orders, arbitrates duplicates and accepts late captures", {
  skip: process.env.CHECKOUT_PGLITE_PATH ? false : "Set CHECKOUT_PGLITE_PATH for isolated Postgres verification",
}, async t => {
  const { PGlite } = require(process.env.CHECKOUT_PGLITE_PATH);
  const db = new PGlite();
  t.after(() => db.close());
  const migration = name => require("node:fs").readFileSync(
    require("node:path").join(root, "supabase/migrations", name + ".sql"), "utf8");
  const read = async sql => (await db.query(sql)).rows[0];
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
  `);
  await db.exec(migration("20260916_website_orders"));
  const cols = "customer_name,customer_email,customer_phone,shipping_address,items,amount_paise";
  const values = "'Test','e@e.in','123','{}','[{}]',100";
  await db.exec(`INSERT INTO website_orders (${cols},created_at,razorpay_order_id)
    VALUES (${values},now()-interval '25 hours','order_old')`);
  await db.exec(migration("20261219_checkout_attempts"));
  await db.exec("SET ROLE service_role");
  const old = await read("SELECT checkout_attempt_hash, checkout_expires_at < now() AS expired FROM website_orders");
  assert.deepEqual(old, { checkout_attempt_hash: null, expired: true });
  const insert = `INSERT INTO website_orders (${cols},checkout_attempt_hash,checkout_request_hash,checkout_token_salt)
    VALUES (${values},repeat('a',64),repeat('b',64),repeat('c',64))
    ON CONFLICT (checkout_attempt_hash) DO NOTHING
    RETURNING id, checkout_expires_at = created_at + interval '24 hours' AS active`;
  assert.equal((await read(insert)).active, true);
  assert.equal(await read(insert), undefined);
  await assert.rejects(db.query(`INSERT INTO website_orders (${cols},checkout_attempt_hash)
    VALUES (${values},repeat('c',64))`), { code: "23514" });
  const confirm = "SELECT mark_website_order_paid('order_old','pay_old',100,'INR')";
  const lookup = "SELECT paid_at,payment_status FROM website_orders WHERE razorpay_order_id='order_old'";
  await db.exec(confirm);
  const paid = await read(lookup);
  assert.equal(paid.payment_status, "paid");
  await db.exec(confirm);
  assert.deepEqual(await read(lookup), paid);
  await assert.rejects(db.query("SELECT mark_website_order_paid('order_old','pay_other',100,'INR')"));
});
