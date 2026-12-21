const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./helper.cjs");

const ADMIN = { id: "4fc8f81b-4cfb-4bc1-80f3-e2a477ca3c48", app_metadata: { role: "admin" } };
const nextServer = { NextResponse: { json: (body, options) => Response.json(body, options) } };
const snapshot = { account: null, dataSources: null, products: null, lastSuccessAt: null, lastError: null, lastRun: null };
const fileWorkspace = { mode: "disabled", retrievalEnabled: false, connectionStatus: "file_workspace", snapshot };
const privateDashboard = { mode: "live", retrievalEnabled: true, connectionStatus: "snapshot_available", snapshot: { ...snapshot, account: { accountId: "123", accountName: "Private merchant account" }, lastError: "Private retrieval error" } };
const request = (body = { confirmRetrieval: true }, origin = "https://example.test") => new Request("https://example.test/api/admin/channels/google-merchant/sync", {
  method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

function harness(user, { authError = null, authThrows = false, serviceThrows = false } = {}) {
  const events = [];
  const mocks = {
    "next/server": nextServer,
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({ auth: { getUser: async () => {
      events.push("authorize");
      if (authThrows) throw new Error("sensitive database credential");
      return { data: { user }, error: authError };
    } } }) },
    "@/lib/channels/google-merchant/service": {
      getMerchantDashboard: async () => { events.push("read"); if (serviceThrows) throw new Error("sensitive database credential"); return privateDashboard; },
      retrieveMerchantDashboard: async actorId => { events.push(`retrieve:${actorId}`); return { mode: "live", snapshot }; },
    },
    "@/components/admin/GoogleMerchantDashboard": () => null,
  };
  return { events, module: path => load(path, mocks) };
}

test("anonymous GET returns only an empty file workspace without service access", async () => {
  const h = harness(null);
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.deepEqual(await response.json(), fileWorkspace);
  assert.deepEqual(h.events, ["authorize"]);
});

test("anonymous POST remains rejected before service access", async () => {
  for (const options of [{}, { authError: new Error("expired session") }]) {
    const h = harness(null, options);
    const response = await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(request());
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(h.events, ["authorize"]);
    assert.equal((await response.json()).code, "SIGN_IN_REQUIRED");
  }
});

test("customer-editable role metadata gets only the empty workspace and cannot retrieve", async () => {
  const h = harness({ id: "f22ae8dc-9089-478d-8496-cc6614808c99", app_metadata: {}, user_metadata: { role: "admin" } });
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), fileWorkspace);
  assert.deepEqual(h.events, ["authorize"]);
  const post = await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(request());
  assert.equal(post.status, 403);
  assert.equal((await post.json()).code, "ADMIN_REQUIRED");
  assert.deepEqual(h.events, ["authorize", "authorize"]);
});

test("verified administrator can read, authorization runs first", async () => {
  const h = harness(ADMIN);
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), privateDashboard);
  assert.deepEqual(h.events, ["authorize", "read"]);
});

test("unavailable authorization returns only the empty workspace while POST stays closed", async () => {
  const h = harness(null, { authThrows: true });
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), fileWorkspace);
  assert.deepEqual(h.events, ["authorize"]);
  const post = await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(request());
  assert.equal(post.status, 503);
  assert.doesNotMatch(await post.text(), /credential|database/);
  assert.deepEqual(h.events, ["authorize", "authorize"]);
});

test("unexpected authorized service failures remain sanitized errors", async () => {
  const h = harness(ADMIN, { serviceThrows: true });
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET();
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /credential|database/);
  assert.deepEqual(h.events, ["authorize", "read"]);
});

test("unexpected workspace access failures remain sanitized errors", async () => {
  const { GET } = load("app/api/admin/channels/google-merchant/route.ts", {
    "next/server": nextServer,
    "@/lib/admin-auth": {},
    "./local-workspace": { isLocalMerchantMockRequest: () => { throw new Error("sensitive database credential"); } },
    "@/lib/channels/google-merchant/service": { getMerchantDashboard: () => assert.fail("must not read the service") },
  });
  const response = await GET(request());
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /credential|database/);
});

test("retrieval requires same origin and explicit bounded confirmation after auth", async () => {
  for (const input of [request({}, "https://attacker.example"), request({}), request({ confirmRetrieval: true, padding: "x".repeat(200) })]) {
    const h = harness(ADMIN);
    const response = await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(input);
    assert.ok([400, 403].includes(response.status));
    assert.deepEqual(h.events, ["authorize"]);
  }
  const h = harness(ADMIN);
  assert.equal((await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(request())).status, 200);
  assert.deepEqual(h.events, ["authorize", `retrieve:${ADMIN.id}`]);
});

test("the public page renders the dashboard without authorization or server data", async () => {
  for (const user of [null, { id: ADMIN.id, app_metadata: {} }, ADMIN]) {
    const h = harness(user, { authThrows: true });
    const result = await h.module("app/admin/channels/google-merchant/page.tsx").default();
    assert.equal(typeof result.type, "function");
    assert.deepEqual(result.props, {});
    assert.deepEqual(h.events, []);
  }
});

function service(config) {
  const events = [];
  const value = load("lib/channels/google-merchant/service.ts", {
    "./config": { getMerchantConfig: () => config },
    "./client": { createGoogleMerchantClient: () => { events.push("adapter"); return { mode: "live" }; } },
    "./mock": { getMockMerchantSnapshot: async () => { events.push("mock"); return snapshot; } },
    "./repository": { readMerchantSnapshot: async id => { events.push(`read:${id}`); return snapshot; } },
    "./sync": { runMerchantSync: async (_adapter, actor, options) => { events.push(`sync:${actor}:${options.accountId}`); return snapshot; } },
  });
  return { value, events };
}

test("disabled dashboard returns unavailable values and makes no data requests", async () => {
  const h = service({ mode: "disabled", accountId: null, retrievalEnabled: false });
  const result = await h.value.getMerchantDashboard();
  assert.equal(result.connectionStatus, "not_configured");
  assert.equal(result.snapshot.products, null);
  assert.deepEqual(h.events, []);
});

test("mock retrieval never creates a live adapter or writes database records", async () => {
  const h = service({ mode: "mock", accountId: null, retrievalEnabled: true });
  const result = await h.value.retrieveMerchantDashboard(ADMIN.id);
  assert.equal(result.mode, "mock");
  assert.equal(result.retrievalEnabled, false);
  assert.deepEqual(h.events, ["mock"]);
});

test("live GET reads only the cached database snapshot", async () => {
  const h = service({ mode: "live", accountId: "123", retrievalEnabled: true });
  await h.value.getMerchantDashboard();
  assert.deepEqual(h.events, ["read:123"]);
});

test("retrieval feature gate and missing account fail before any adapter or DB access", async () => {
  for (const config of [{ mode: "live", accountId: "123", retrievalEnabled: false }, { mode: "live", accountId: null, retrievalEnabled: true }]) {
    const h = service(config);
    await assert.rejects(h.value.retrieveMerchantDashboard(ADMIN.id), error => ["RETRIEVAL_DISABLED", "CHANNEL_DISABLED"].includes(error.code));
    assert.deepEqual(h.events, []);
  }
});

test("authorized enabled retrieval records actor and expected account", async () => {
  const h = service({ mode: "live", accountId: "123", retrievalEnabled: true });
  await h.value.retrieveMerchantDashboard(ADMIN.id);
  assert.deepEqual(h.events, ["adapter", `sync:${ADMIN.id}:123`]);
});
