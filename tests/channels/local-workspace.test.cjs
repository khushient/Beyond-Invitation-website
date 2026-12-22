const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./helper.cjs");

function environment(t, values) {
  const keys = ["NODE_ENV", "GOOGLE_MERCHANT_MODE", "VERCEL", "VERCEL_ENV", "NETLIFY"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) values[key] === undefined ? delete process.env[key] : process.env[key] = values[key];
  t.after(() => { for (const key of keys) previous[key] === undefined ? delete process.env[key] : process.env[key] = previous[key]; });
}
function harness(host = "localhost:3000", extra = {}) {
  const events = [];
  const headerBag = new Headers({ host, ...extra });
  const mocks = {
    "next/headers": { headers: async () => headerBag },
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => { events.push("auth"); return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } }; } },
    "@/lib/channels/google-merchant/service": { getMerchantDashboard: async () => { events.push("mock-read"); return { mode: "mock" }; }, retrieveMerchantDashboard: async () => { events.push("mock-read"); return { mode: "mock" }; } },
    "@/components/admin/GoogleMerchantDashboard": () => null,
    "@/components/admin/AdminUsersDashboard": () => null,
  };
  return { events, headers: headerBag, module: file => load(file, mocks) };
}

test("local development opens admin pages and APIs without a Supabase session", async (t) => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "mock" });
  for (const [host, address] of [
    ["localhost:3000", "::1"],
    ["127.0.0.1:3001", "127.0.0.1"],
    ["[::1]", "::1"],
  ]) {
    const h = harness(host, {
      "x-forwarded-host": host,
      "x-forwarded-for": address,
      "x-forwarded-proto": "http",
      origin: "http://" + host,
    });
    const response = await h
      .module("app/api/admin/channels/google-merchant/route.ts")
      .GET(
        new Request("http://" + host + "/api/admin/channels/google-merchant", {
          headers: h.headers,
        }),
      );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    for (const page of ["channels/google-merchant", "users"]) {
      const view = await h.module(`app/admin/${page}/page.tsx`).default({});
      assert.equal(view.props.canManageUsers, true);
    }
    assert.deepEqual(h.events, ["mock-read"]);
  }
});

test("production, deployments and public hosts still require administrator authentication", async (t) => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "live" });
  for (const changes of [
    { NODE_ENV: "production" },
    { NODE_ENV: "test" },
    { VERCEL: "1" },
    { VERCEL_ENV: "preview" },
    { NETLIFY: "true" },
    { host: "public.example" },
  ]) {
    process.env.NODE_ENV = changes.NODE_ENV || "development";
    changes.VERCEL
      ? (process.env.VERCEL = changes.VERCEL)
      : delete process.env.VERCEL;
    changes.VERCEL_ENV
      ? (process.env.VERCEL_ENV = changes.VERCEL_ENV)
      : delete process.env.VERCEL_ENV;
    changes.NETLIFY
      ? (process.env.NETLIFY = changes.NETLIFY)
      : delete process.env.NETLIFY;
    const h = harness(changes.host || "localhost:3000");
    const response = await h
      .module("app/api/admin/channels/google-merchant/route.ts")
      .GET(
        new Request(
          "http://localhost:3000/api/admin/channels/google-merchant",
          { headers: h.headers },
        ),
      );
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "SIGN_IN_REQUIRED");
    assert.deepEqual(h.events, ["auth"]);
    const post = await h
      .module("app/api/admin/channels/google-merchant/sync/route.ts")
      .POST(
        new Request(
          "http://localhost:3000/api/admin/channels/google-merchant/sync",
          { method: "POST", headers: h.headers },
        ),
      );
    assert.equal(post.status, 401);
    assert.deepEqual(h.events, ["auth", "auth"]);
  }
});

test("production guests must sign in before loading the dashboard", async t => {
  environment(t, { NODE_ENV: "production", GOOGLE_MERCHANT_MODE: "live", VERCEL: "1", VERCEL_ENV: "production" });
  const h = harness("public.example");
  await assert.rejects(h.module("app/admin/channels/google-merchant/page.tsx").default({}), /NEXT_REDIRECT/);
  assert.deepEqual(h.events, ["auth"]);
});

test("misleading hosts, remote clients and cross-origin requests still need a session", async (t) => {
  environment(t, { NODE_ENV: "development", GOOGLE_MERCHANT_MODE: "mock" });
  for (const extra of [
    { host: "localhost.attacker.example" },
    { host: "127.0.0.1:3000@public.example" },
    { host: "public.example", "x-forwarded-host": "localhost:3000" },
    { "x-forwarded-host": "public.example" },
    { "x-forwarded-for": "192.0.2.1" },
    { "x-forwarded-for": "::1, 127.0.0.1" },
    { forwarded: "for=192.0.2.1" },
    { origin: "https://attacker.example" },
    { origin: "http://localhost:3001" },
  ]) {
    const h = harness("localhost:3000", extra);
    const req = new Request(
      "http://localhost:3000/api/admin/channels/google-merchant",
      { headers: h.headers },
    );
    assert.equal(
      (
        await h
          .module("app/api/admin/channels/google-merchant/route.ts")
          .GET(req)
      ).status,
      401,
    );
    assert.deepEqual(h.events, ["auth"]);
  }
});

test("local development skips session refresh only for admin and public pages", async (t) => {
  environment(t, { NODE_ENV: "development" });
  let refreshes = 0;
  const { middleware } = load("middleware.ts", {
    "next/server": { NextResponse: { next: () => new Response() } },
    "@/lib/supabase/session": {
      refreshAuthSession: async () => {
        refreshes++;
        return new Response();
      },
    },
  });
  const request = (path) =>
    middleware({
      nextUrl: new URL("http://localhost:3000" + path),
      headers: new Headers({ host: "localhost:3000" }),
    });
  for (const path of ["/admin", "/admin/users"]) {
    assert.equal(
      (await request(path)).headers.get("cache-control"),
      "private, no-store",
    );
  }
  assert.equal(refreshes, 0);
  await request("/account");
  await request("/administrator");
  assert.equal(refreshes, 2);
});

test("public-host middleware refreshes admin sessions and skips public social images", async t => {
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
      for (const path of ["/social/homepage", "/social/homepage/"]) {
        events.length = 0;
        await middleware(request(path));
        assert.deepEqual(events, ["next"]);
      }
      for (const path of ["/admin/channels/google-merchant", "/admin/channels/google-merchant/", "/admin/orders", "/admin/channels", "/admin/channels/google-merchant/settings", "/admin/channels/google-merchant-other", "/social/homepage/private", "/social/homepage-other"]) {
        events.length = 0;
        await middleware(request(path));
        assert.deepEqual(events, ["auth"]);
      }
    }
  }
});
