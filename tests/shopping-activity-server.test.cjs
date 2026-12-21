const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

const REQUEST = "11111111-2222-4333-8444-555555555555";
const USER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VISITOR = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const ENQUIRY = "cccccccc-dddd-4eee-8fff-111111111111";
const snapshot = (changes) => ({
  requestId: REQUEST,
  cart: [{ slug: "card-one", quantity: 100 }],
  wishlist: ["card-two"],
  ...changes,
});
const request = (body = snapshot(), headers = {}, method = "POST") =>
  new Request("https://example.test/api/shopping-activity", {
    method,
    headers: {
      origin: "https://example.test",
      "content-type": "application/json",
      cookie: "beyond_invitation_cookie_consent=v3%3Aaccepted",
      "x-shopping-user": "guest",
      ...headers,
    },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });

function harness(options = {}) {
  const calls = {
    auth: 0,
    rpc: [],
    tables: [],
    admin: 0,
    products: [],
    users: [],
    receipts: [],
  };
  class AdminError extends Error {
    constructor(status) {
      super("private authorization context");
      this.status = status;
    }
  }
  const rows = options.rows || [];
  const events = options.events || [];
  const db = {
    async rpc(name, body) {
      calls.rpc.push({ name, body });
      return { data: { recorded: true }, error: options.rpcError || null };
    },
    auth: {
      admin: {
        async getUserById(id) {
          calls.users.push(id);
          if (options.accountError) throw new Error("private account error");
          return {
            data: {
              user:
                options.account === undefined
                  ? {
                      email: "fixture@example.test",
                      user_metadata: { full_name: "Fixture Customer" },
                    }
                  : options.account,
            },
            error: null,
          };
        },
      },
    },
    from(table) {
      calls.tables.push(table);
      const filters = [];
      let count = Infinity;
      const query = {
        select() {
          return query;
        },
        order() {
          return query;
        },
        abortSignal() {
          return query;
        },
        limit(value) {
          count = value;
          return query;
        },
        eq(key, value) {
          filters.push((row) => row[key] === value);
          return query;
        },
        in(key, values) {
          filters.push((row) => values.includes(row[key]));
          return query;
        },
        neq(key, value) {
          filters.push((row) => JSON.stringify(row[key]) !== value);
          return query;
        },
        gte(key, value) {
          filters.push((row) => row[key] >= value);
          return query;
        },
        or(value) {
          calls.cursor = value;
          return query;
        },
        async maybeSingle() {
          return {
            data:
              rows.find((row) => filters.every((filter) => filter(row))) ||
              null,
            error: options.readError || null,
          };
        },
        then(resolve, reject) {
          return Promise.resolve({
            data: (table === "website_shopping_sessions" ? rows
              : table === "website_contact_enquiries" ? options.enquiries || []
              : table === "website_orders" ? options.orders || [] : events)
              .filter((row) => filters.every((filter) => filter(row)))
              .slice(0, count),
            error: options.tableErrors?.[table] || options.readError || null,
          }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const receiptHelper = {
    readShoppingEnquiryReceipt: (incoming, owner) => {
      calls.receipts.push({ owner, cookie: incoming.headers.get("cookie") });
      return options.enquiryId || null;
    },
    clearShoppingEnquiryCookie: () => "beyond_enquiry_receipt=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  };
  const service = load("lib/shopping-activity.ts", {
    "@/lib/shopping-enquiry-receipt": receiptHelper,
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => db },
    "@/lib/supabase/auth-server": {
      getSupabaseAuthServerClient: async () => ({
        auth: {
          getUser: async () => {
            calls.auth += 1;
            return {
              data: { user: options.user || null },
              error: options.authError || null,
            };
          },
        },
      }),
    },
    "@/lib/admin-auth": {
      FulfillmentAdminError: AdminError,
      requireAdmin: async () => {
        calls.admin += 1;
        if (options.deny) throw new AdminError(401);
        return { id: USER };
      },
    },
    "@/lib/catalog": {
      fetchErpProductsBySlugs: async (slugs) => {
        calls.products.push(slugs);
        if (options.catalogueError) throw new Error("private catalogue error");
        return slugs
          .filter((slug) => slug === "card-one")
          .map((slug) => ({
            slug,
            name: "Verified catalogue name",
            itemCode: "CARD-1",
            images: ["/card.png"],
            price: 12,
          }));
      },
    },
  });
  const mocks = {
    "@/lib/shopping-activity": service,
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: options.deny ? null : { id: USER, app_metadata: { role: "admin" } } } }) },
    }) },
    "@/lib/shopping-enquiry-receipt": receiptHelper,
    "next/server": {
      NextResponse: { json: (body, init) => Response.json(body, init) },
    },
  };
  return {
    service,
    calls,
    public: load("app/api/shopping-activity/route.ts", mocks),
    admin: load("app/api/admin/shopping-activity/route.ts", mocks),
    detail: load("app/api/admin/shopping-activity/[id]/route.ts", mocks),
  };
}

test("consent, origin and request bounds are checked before identity or storage", async () => {
  const h = harness();
  for (const cookie of [
    "",
    "beyond_invitation_cookie_consent=v2%3Aaccepted",
    "beyond_invitation_cookie_consent=v3%3Adeclined",
    "beyond_invitation_cookie_consent=v3%3Aaccepted; beyond_invitation_cookie_consent=v3%3Adeclined",
  ]) {
    const response = await h.public.POST(request(snapshot(), { cookie }));
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("set-cookie"), null);
  }
  assert.equal(
    (await h.public.POST(request(snapshot(), { origin: "https://other.test" })))
      .status,
    403,
  );
  assert.equal(
    (await h.public.POST(request(snapshot(), { "content-type": "text/plain" })))
      .status,
    415,
  );
  assert.equal(
    (await h.public.POST(request(snapshot(), { "content-length": "300000" })))
      .status,
    413,
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(262145));
      controller.close();
    },
  });
  const streamed = new Request("https://example.test/api/shopping-activity", {
    method: "POST",
    headers: request().headers,
    body: stream,
    duplex: "half",
  });
  assert.equal((await h.public.POST(streamed)).status, 413);
  assert.equal(h.calls.auth, 0);
  assert.equal(h.calls.rpc.length, 0);
});

test("snapshot validation canonicalizes references and excludes untrusted metadata", () => {
  const h = harness();
  const result = h.service.validateShoppingSnapshot(
    snapshot({
      cart: [
        { slug: " z ", quantity: 2, name: "Forged name", price: 0 },
        { slug: "a", quantity: 5 },
      ],
      wishlist: ["z", " a "],
      userId: USER,
      email: "private@example.test",
      phone: "+919876543210",
      contact_enquiry_id: ENQUIRY,
    }),
  );
  assert.deepEqual(result, {
    requestId: REQUEST,
    cart: [
      { slug: "a", quantity: 5 },
      { slug: "z", quantity: 2 },
    ],
    wishlist: ["a", "z"],
  });
  for (const change of [
    { requestId: "bad" },
    { cart: [{ slug: "a", quantity: 0 }] },
    { cart: [{ slug: "a", quantity: 1.1 }] },
    { cart: [{ slug: "a", quantity: 1000000001 }] },
    { cart: [{ slug: "a", quantity: "1" }] },
    { cart: [{ slug: "a", other: 1 }] },
    { cart: [{ slug: "../x", quantity: 1 }] },
    {
      cart: [
        { slug: "a", quantity: 1 },
        { slug: " a ", quantity: 2 },
      ],
    },
    { wishlist: ["a", " a "] },
    { wishlist: ["a/b"] },
    { wishlist: Array.from({ length: 501 }, (_, i) => `card-${i}`) },
  ])
    assert.throws(
      () => h.service.validateShoppingSnapshot(snapshot(change)),
      h.service.ShoppingActivityError,
    );
});

test("verified owner controls writes and stale or failed sessions cannot become guests", async () => {
  const signedIn = harness({ user: { id: USER } });
  assert.equal((await signedIn.public.POST(request())).status, 409);
  assert.equal(signedIn.calls.rpc.length, 0);
  assert.equal(
    (
      await signedIn.public.POST(
        request(snapshot(), { "x-shopping-user": USER }),
      )
    ).status,
    200,
  );
  assert.equal(signedIn.calls.rpc[0].body.p_user_id, USER);
  const guest = harness({ authError: { name: "AuthSessionMissingError" } });
  assert.equal((await guest.public.POST(request())).status, 200);
  assert.equal(guest.calls.rpc[0].body.p_user_id, null);
  const broken = harness({
    authError: { name: "AuthApiError", message: "private upstream error" },
  });
  assert.equal((await broken.public.POST(request())).status, 503);
  assert.equal(broken.calls.rpc.length, 0);
});

test("lost bootstrap responses retry with the same visitor and request, while cookies are HttpOnly", async () => {
  const h = harness();
  const first = await h.public.POST(request());
  const retry = await h.public.POST(request());
  assert.equal(first.status, 200);
  assert.equal(retry.status, 200);
  assert.deepEqual(h.calls.rpc[1], h.calls.rpc[0]);
  assert.equal(h.calls.rpc[0].body.p_visitor_id, REQUEST);
  assert.match(
    first.headers.get("set-cookie"),
    /HttpOnly; SameSite=Lax; Max-Age=7776000/,
  );
  const saved = await h.public.POST(
    request(snapshot(), {
      cookie: `beyond_invitation_cookie_consent=v3%3Aaccepted; beyond_shopping_visitor=${VISITOR}`,
    }),
  );
  assert.equal(saved.headers.get("set-cookie"), null);
  assert.equal(h.calls.rpc[2].body.p_visitor_id, VISITOR);
});

test("fresh empty snapshots create nothing and revocation only clears the cookie", async () => {
  const h = harness();
  assert.equal(
    (await h.public.POST(request(snapshot({ cart: [], wishlist: [] })))).status,
    200,
  );
  assert.equal(h.calls.auth, 0);
  assert.equal(h.calls.rpc.length, 0);
  const response = await h.public.DELETE(
    request(
      null,
      { cookie: "beyond_invitation_cookie_consent=v3%3Adeclined" },
      "DELETE",
    ),
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  assert.match(response.headers.get("set-cookie"), /beyond_shopping_visitor=;/);
  assert.match(response.headers.get("set-cookie"), /beyond_enquiry_receipt=;/);
  assert.equal(h.calls.rpc.length, 0);
  assert.equal(
    (
      await h.public.DELETE(
        request(null, { origin: "https://other.test" }, "DELETE"),
      )
    ).status,
    403,
  );
});

test("public rate limits and database failures fail quietly without affecting shopping", async () => {
  const h = harness({
    rpcError: { code: "PGRST202", message: "private database error" },
  });
  const response = await h.public.POST(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { success: false });
  for (let i = 0; i < 119; i += 1)
    assert.equal(h.service.takeShoppingAllowance(request()), true);
  assert.equal((await h.public.POST(request())).status, 429);
  assert.equal(h.calls.rpc.length, 1);
});

test("both report endpoints authorize staff before loading the list and details", async () => {
  const session = row(1);
  const h = harness({ rows: [session] });
  const list = await h.admin.GET(
    new Request("https://example.test/api/admin/shopping-activity"),
  );
  assert.equal(list.status, 200);
  assert.equal((await list.json()).sessions[0].id, session.id);
  const detail = await h.detail.GET(
    new Request(
      `https://example.test/api/admin/shopping-activity/${session.id}`,
    ),
    { params: Promise.resolve({ id: session.id }) },
  );
  assert.equal(detail.status, 200);
  assert.deepEqual(await detail.json(), { events: [], nextCursor: null });
  assert.equal(h.calls.admin, 2);
  assert.equal(h.calls.auth, 0);
});

test("guests cannot fetch reports or read administrative services directly", async () => {
  const h = harness({ deny: true, rows: [row(1)] });
  const req = new Request("https://example.test/api/admin/shopping-activity");
  assert.equal((await h.admin.GET(req)).status, 401);
  assert.equal((await h.detail.GET(req, { params: Promise.resolve({ id: USER }) })).status, 401);
  await assert.rejects(h.service.listShoppingActivity(), error => error.status === 401);
  await assert.rejects(h.service.readShoppingHistory(USER), error => error.status === 401);
  assert.deepEqual(h.calls.tables, []);
});

test("shopping activity page refreshes the session and disables caching", async () => {
  let authCalls = 0;
  const { middleware } = load("middleware.ts", {
    "next/server": {
      NextResponse: { next: () => new Response(null, { status: 200 }) },
    },
    "@/lib/supabase/session": {
      refreshAuthSession: async () => {
        authCalls += 1;
        return new Response(null, { status: 200 });
      },
    },
  });
  for (const path of [
    "/admin/shopping-activity",
    "/admin/shopping-activity/",
  ]) {
    const response = await middleware({
      nextUrl: new URL(`https://example.test${path}`),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(authCalls, 2);
});

function row(index, changes = {}) {
  return {
    id: `12345678-1234-4234-8234-${String(index).padStart(12, "0")}`,
    user_id: index === 1 ? USER : null,
    contact_enquiry_id: null,
    cart: [{ slug: "card-one", quantity: 100 }],
    wishlist: ["missing-card"],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...changes,
  };
}

test("admin list paginates, excludes expired sessions, and uses catalogue and verified account details", async () => {
  const rows = Array.from({ length: 26 }, (_, i) => row(i + 1));
  rows.unshift(row(99, { updated_at: "2000-01-01T00:00:00.000Z" }));
  const h = harness({ rows });
  const page = await h.service.listShoppingActivity();
  assert.equal(page.sessions.length, 25);
  assert.ok(page.nextCursor);
  assert.equal(page.sessions[0].customerName, "Fixture Customer");
  assert.equal(page.sessions[0].cart[0].name, "Verified catalogue name");
  assert.equal(page.sessions[0].wishlist[0].available, false);
  assert.equal(page.sessions[1].customerEmail, null);
  assert.match(page.sessions[1].visitorLabel, /^Guest /);
  assert.equal("visitor_id" in page.sessions[0], false);
  assert.deepEqual(h.calls.users, [USER]);
  const missing = harness({
    rows: [row(1)],
    catalogueError: true,
    account: null,
  });
  const fallback = await missing.service.listShoppingActivity();
  assert.equal(fallback.sessions[0].cart[0].available, false);
  assert.equal(fallback.sessions[0].customerName, null);
  await assert.rejects(
    h.service.listShoppingActivity("unsafe'cursor"),
    h.service.ShoppingActivityError,
  );
});

test("admin history hides no-op receipts, filters old events, and reports missing setup clearly", async () => {
  const session = row(1);
  const change = {
    kind: "cart_added",
    slug: "card-one",
    quantity: 100,
    previousQuantity: 0,
  };
  const h = harness({
    rows: [session],
    events: [
      {
        id: REQUEST,
        session_id: session.id,
        changes: [change],
        created_at: new Date().toISOString(),
      },
      {
        id: USER,
        session_id: session.id,
        changes: [],
        created_at: new Date().toISOString(),
      },
      {
        id: VISITOR,
        session_id: session.id,
        changes: [change],
        created_at: "2000-01-01T00:00:00.000Z",
      },
    ],
  });
  const page = await h.service.readShoppingHistory(session.id);
  assert.equal(page.events.length, 1);
  assert.equal(page.events[0].changes[0].name, "Verified catalogue name");
  await assert.rejects(
    h.service.readShoppingHistory(REQUEST),
    (error) => error.status === 404,
  );
  const missing = harness({ readError: { code: "42P01" } });
  const response = await missing.admin.GET(
    new Request("https://example.test/api/admin/shopping-activity"),
  );
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /SHOPPING_ACTIVITY_SETUP.md/);
});

test("only the verified owner-scoped enquiry receipt reaches the snapshot RPC", async () => {
  const h = harness({ user: { id: USER }, enquiryId: ENQUIRY });
  const first = await h.public.POST(request(snapshot({ phone: "+919000000000", enquiryId: REQUEST }), {
    "x-shopping-user": USER,
  }));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { success: true });
  assert.equal(h.calls.receipts[0].owner, USER);
  assert.equal(h.calls.rpc[0].name, "record_website_shopping_snapshot_with_contact");
  assert.equal(h.calls.rpc[0].body.p_contact_enquiry_id, ENQUIRY);
  assert.equal(JSON.stringify(h.calls.rpc).includes("+919000000000"), false);
  const mismatch = harness({ user: { id: USER }, enquiryId: ENQUIRY });
  assert.equal((await mismatch.public.POST(request())).status, 409);
  assert.equal(mismatch.calls.receipts.length, 0);
  const noReceipt = harness();
  await noReceipt.public.POST(request(snapshot({ contact_enquiry_id: ENQUIRY })));
  assert.equal(noReceipt.calls.rpc[0].body.p_contact_enquiry_id, null);
  const missingMigration = harness({ enquiryId: ENQUIRY, rpcError: { code: "PGRST202" } });
  assert.equal((await missingMigration.public.POST(request())).status, 503);
  assert.equal(missingMigration.calls.rpc.length, 1);
  const missingColumn = harness({ readError: { code: "42703" } });
  await assert.rejects(missingColumn.service.listShoppingActivity(), (error) =>
    error.status === 503 && error.message.includes("20261207_shopping_activity_contacts.sql"));
});

test("guest enquiry phones are normalized, take precedence, and stay out of shopping history", async () => {
  const session = row(2, { contact_enquiry_id: ENQUIRY });
  const h = harness({
    rows: [session],
    enquiries: [{ id: ENQUIRY, name: "Submitted name", email: "submitted@example.test", mobile: "9876543210" }],
    events: [{ id: REQUEST, session_id: session.id, created_at: new Date().toISOString(), changes: [
      { kind: "cart_present", slug: "card-one", quantity: 100, previousQuantity: 0 },
    ] }],
  });
  const result = (await h.service.listShoppingActivity()).sessions[0];
  assert.equal(result.customerName, "Submitted name");
  assert.equal(result.customerEmail, "submitted@example.test");
  assert.equal(result.customerPhone, "+919876543210");
  assert.equal(result.phoneSource, "enquiry");
  assert.equal("contact_enquiry_id" in result, false);
  assert.equal(h.calls.tables.includes("website_orders"), false);
  const history = await h.service.readShoppingHistory(session.id);
  assert.equal(JSON.stringify(history).includes("9876543210"), false);
  assert.equal(JSON.stringify(history).includes("submitted@example.test"), false);
  assert.equal(h.calls.admin, 2);
});

test("enquiry, account and exact-user checkout fallbacks are ordered and independent", async () => {
  const session = row(1, { contact_enquiry_id: ENQUIRY });
  const options = {
    rows: [session],
    enquiries: [{ id: ENQUIRY, name: "Enquiry", email: "", mobile: "9876543210" }],
    account: { phone: "+44 7700 900123", email: "account@example.test", user_metadata: { name: "Account" } },
    orders: [
      { user_id: VISITOR, customer_name: "Another customer", customer_email: "account@example.test", customer_phone: "+15555550111" },
      { user_id: USER, customer_name: "Invalid recent checkout", customer_phone: "ask me" },
      { user_id: USER, customer_name: "Checkout", customer_email: "checkout@example.test", customer_phone: "09876543211" },
    ],
  };
  const linked = (await harness(options).service.listShoppingActivity()).sessions[0];
  assert.equal(linked.customerName, "Enquiry");
  assert.equal(linked.customerEmail, "account@example.test");
  assert.equal(linked.customerPhone, "+919876543210");
  assert.equal(linked.phoneSource, "enquiry");
  const account = (await harness({ ...options, enquiries: [] }).service.listShoppingActivity()).sessions[0];
  assert.equal(account.customerPhone, "+447700900123");
  assert.equal(account.phoneSource, "account");
  const checkout = (await harness({ ...options, enquiries: [], accountError: true }).service.listShoppingActivity()).sessions[0];
  assert.equal(checkout.customerPhone, "+919876543211");
  assert.equal(checkout.customerName, "Checkout");
  assert.equal(checkout.phoneSource, "checkout");
  const unavailable = (await harness({ ...options, account: null, tableErrors: {
    website_contact_enquiries: { code: "42P01" }, website_orders: { code: "42P01" },
  } }).service.listShoppingActivity()).sessions[0];
  assert.equal(unavailable.customerPhone, null);
  assert.equal(unavailable.phoneSource, null);
  assert.equal(unavailable.cart[0].quantity, 100);
});

test("phone normalization avoids unsafe links and ambiguous international guesses", () => {
  const { normalizeShoppingPhone: normalize } = harness().service;
  assert.equal(normalize("+1 (415) 555-1234"), "+14155551234");
  assert.equal(normalize("0044 7700 900123"), "+447700900123");
  assert.equal(normalize("919876543210"), "+919876543210");
  assert.equal(normalize("447700900123", true), "+447700900123");
  assert.equal(normalize("6591234567", true), "+6591234567");
  for (const value of [null, "", "447700900123", "12345", "+01234567890", "+1 415 555 1234 ext 4", "javascript:alert(1)", "++919876543210"])
    assert.equal(normalize(value), null);
});
