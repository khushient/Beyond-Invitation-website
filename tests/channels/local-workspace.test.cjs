const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./helper.cjs");

function environment(t, values) {
  const keys = ["NODE_ENV", "GOOGLE_MERCHANT_MODE", "VERCEL", "VERCEL_ENV"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) values[key] === undefined ? delete process.env[key] : process.env[key] = values[key];
  t.after(() => { for (const key of keys) previous[key] === undefined ? delete process.env[key] : process.env[key] = previous[key]; });
}
function harness(host = "localhost:3000") {
  const events = [];
  const headerBag = new Headers({ host });
  const mocks = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => { events.push("auth"); return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } }; } },
    "@/lib/channels/google-merchant/service": { getMerchantDashboard: async () => { events.push("mock-read"); return { mode: "mock" }; }, retrieveMerchantDashboard: async () => { events.push("mock-read"); return { mode: "mock" }; } },
    "@/components/admin/GoogleMerchantDashboard": () => null,
  };
  return { events, headers: headerBag, module: file => load(file, mocks) };
}

test("explicit localhost development mock page and GET work without Supabase login", async t => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "mock" });
  const h = harness();
  const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET(new Request("http://localhost:3000/api/admin/channels/google-merchant", { headers: h.headers }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).mode, "mock");
  const page = await h.module("app/admin/channels/google-merchant/page.tsx").default();
  assert.equal(typeof page.type, "function");
  assert.deepEqual(h.events, ["mock-read"]);
});

test("live, production, deployed and public-host requests get only the public file workspace", async t => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "mock" });
  for (const changes of [
    { GOOGLE_MERCHANT_MODE: "live" }, { NODE_ENV: "production" }, { VERCEL: "1" }, { VERCEL_ENV: "preview" }, { host: "public.example" },
  ]) {
    process.env.NODE_ENV = changes.NODE_ENV || "development";
    process.env.GOOGLE_MERCHANT_MODE = changes.GOOGLE_MERCHANT_MODE || "mock";
    changes.VERCEL ? process.env.VERCEL = changes.VERCEL : delete process.env.VERCEL;
    changes.VERCEL_ENV ? process.env.VERCEL_ENV = changes.VERCEL_ENV : delete process.env.VERCEL_ENV;
    const h = harness(changes.host || "localhost:3000");
    const response = await h.module("app/api/admin/channels/google-merchant/route.ts").GET(new Request("http://localhost:3000/api/admin/channels/google-merchant", { headers: h.headers }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      mode: "disabled", retrievalEnabled: false, connectionStatus: "file_workspace",
      snapshot: { account: null, dataSources: null, products: null, lastSuccessAt: null, lastError: null, lastRun: null },
    });
    assert.deepEqual(h.events, ["auth"]);
    const post = await h.module("app/api/admin/channels/google-merchant/sync/route.ts").POST(new Request("http://localhost:3000/api/admin/channels/google-merchant/sync", { method: "POST", headers: h.headers }));
    assert.equal(post.status, 401);
    assert.deepEqual(h.events, ["auth", "auth"]);
  }
});

test("the production dashboard page renders on a public host without authentication", async t => {
  environment(t, { NODE_ENV: "production", GOOGLE_MERCHANT_MODE: "live", VERCEL: "1", VERCEL_ENV: "production" });
  const h = harness("public.example");
  const page = await h.module("app/admin/channels/google-merchant/page.tsx").default();
  assert.equal(typeof page.type, "function");
  assert.deepEqual(page.props, {});
  assert.deepEqual(h.events, []);
});

test("mock host checks support loopback addresses and reject cross-origin or proxy rewrites", t => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "mock" });
  const { isLocalMerchantMockRequest } = harness().module("lib/channels/google-merchant/access.ts");
  for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"])
    assert.equal(isLocalMerchantMockRequest(new Headers({ host, "x-forwarded-host": host })), true);
  for (const headers of [
    { host: "localhost:3000", origin: "https://attacker.example" },
    { host: "localhost:3000", "x-forwarded-host": "public.example" },
    { host: "localhost.attacker.example" }, { host: "localhost@attacker.example" }, { host: "localhost/path" }, {},
  ]) assert.equal(isLocalMerchantMockRequest(new Headers(headers)), false);
});

test("middleware skips Supabase only for exact public Merchant and social-image paths in all environments", async t => {
  environment(t, { NODE_ENV: "production", GOOGLE_MERCHANT_MODE: "live", VERCEL: "1", VERCEL_ENV: "production" });
  const events = [];
  const response = { cookies: { getAll: () => [] }, headers: new Headers() };
  const { middleware } = load("middleware.ts", {
    "next/server": { NextResponse: { next: () => { events.push("next"); return response; } } },
    "@/lib/supabase/session": { refreshAuthSession: async () => { events.push("auth"); return response; } },
  });
  const request = pathname => ({ nextUrl: new URL(`https://public.example${pathname}`), headers: new Headers({ host: "public.example" }) });
  for (const nodeEnv of ["production", "development"]) {
    process.env.NODE_ENV = nodeEnv;
    for (const mode of ["live", "mock", "disabled", "enabled"]) {
      process.env.GOOGLE_MERCHANT_MODE = mode;
      for (const path of ["/admin/channels/google-merchant", "/admin/channels/google-merchant/", "/social/homepage", "/social/homepage/"]) {
        events.length = 0;
        await middleware(request(path));
        assert.deepEqual(events, ["next"]);
      }
      for (const path of ["/admin/orders", "/admin/channels", "/admin/channels/google-merchant/settings", "/admin/channels/google-merchant-other", "/social/homepage/private", "/social/homepage-other"]) {
        events.length = 0;
        await middleware(request(path));
        assert.deepEqual(events, ["auth"]);
      }
    }
  }
});
