const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { renderToStaticMarkup } = require("react-dom/server");
const { load } = require("./channels/helper.cjs");

const owner = { id: randomUUID(), app_metadata: {} };
const otherOwner = { id: randomUUID(), app_metadata: {} };
const staff = { id: randomUUID(), app_metadata: { role: "admin" } };
const customer = {
  id: randomUUID(),
  email: "test@example.test",
  email_confirmed_at: "2026-12-01T10:00:00Z",
  user_metadata: { role: "admin", full_name: "Fixture", extra: "private-data" },
  app_metadata: { provider: "google", other: 42 },
};
process.env.SUPER_ADMIN_USER_IDS =
  " " + owner.id.toUpperCase() + ",invalid," + otherOwner.id;
process.env.ADMIN_USER_IDS = "";

function session(user) {
  const state = { user, checks: 0, privileged: 0 };
  state.mocks = {
    "@/lib/supabase/auth-server": {
      getSupabaseAuthServerClient: async () => ({
        auth: {
          getUser: async () => {
            state.checks++;
            return { data: { user: state.user }, error: state.error };
          },
          getSession: () => assert.fail("Never authorize with stored claims"),
        },
      }),
    },
    "@/lib/supabase/admin": {
      getSupabaseAdminClient: () => {
        state.privileged++;
        if (!state.db) throw new Error("private-data");
        return state.db;
      },
    },
    "next/navigation": {
      redirect: (url) => {
        throw Object.assign(new Error("redirect"), { url });
      },
    },
  };
  return state;
}

function files(dir, suffix) {
  return fs
    .readdirSync(dir, { recursive: true })
    .map((x) => dir + "/" + x.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(suffix));
}

const origin = "https://example.test";
function request(method, body, from = origin) {
  return new Request(origin + "/api/admin/users", {
    method,
    headers: { origin: from, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("all admin HTTP exports deny guests and customers before validation, uploads or privileged reads", async () => {
  const h = session(null);
  const routes = files("app/api/admin", "/route.ts");
  let checked = 0;
  for (const path of routes) {
    const route = load(path, h.mocks);
    const methods = Object.keys(route).filter((k) =>
      /^(GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS)$/.test(k),
    );
    assert.ok(methods.length, path);
    for (const method of methods) {
      for (const [user, status] of [
        [null, 401],
        [customer, 403],
      ]) {
        h.user = user;
        const res = await route[method](request(method), {
          params: Promise.resolve({}),
        });
        assert.equal(res.status, status, path + " " + method);
        assert.equal(res.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(Object.keys(await res.json()).sort(), [
          "code",
          "error",
        ]);
        assert.equal(h.privileged, 0);
        checked++;
      }
    }
  }
  assert.ok(checked >= 54);
  assert.equal(h.checks, checked);
});

test("every admin page gates its own subtree, keeps path and query, and limits the users page to owners", async () => {
  const h = session(null);
  const paths = files("app/admin", "/page.tsx");
  assert.ok(paths.length >= 11);
  for (const path of paths) {
    const protectedComponent = () => "protected-data";
    const mocks = {
      ...h.mocks,
      "@/lib/admin/payment-reconciliation": {
        paymentReconciliation: async () => ({
          report: null,
          error: "protected-data",
          status: 503,
        }),
      },
    };
    for (const match of fs
      .readFileSync(path, "utf8")
      .matchAll(/from "(@\/components\/admin\/[^"]+)(?<!css)"/g)) {
      mocks[match[1]] = Object.assign(protectedComponent, {
        OrderShell: protectedComponent,
      });
    }
    const page = load(path, mocks).default;
    const destination = path
      .slice(3, -"/page.tsx".length)
      .replace("[id]", staff.id);
    const props = {
      searchParams: Promise.resolve({ filter: "pending", _rsc: "avoid" }),
      params: Promise.resolve({ id: staff.id }),
    };
    h.user = null;
    await assert.rejects(
      page(props),
      (error) =>
        error.url ===
        "/sign-in?next=" + encodeURIComponent(destination + "?filter=pending"),
    );
    for (const user of [customer, staff, owner]) {
      h.user = user;
      const view = await page(props);
      const html = renderToStaticMarkup(view);
      if (
        user === customer ||
        (user === staff && destination === "/admin/users")
      ) {
        assert.match(html, /Access Denied/);
        assert.doesNotMatch(html, /protected-data|private-data/);
      } else {
        assert.equal(view.props.canManageUsers, user === owner);
        assert.match(html, /protected-data/);
      }
    }
    assert.equal(h.privileged, 0);
  }
});

test("login destinations must survive URL normalization on the same origin", () => {
  const { safeAuthRedirect } = load("lib/auth.ts");
  for (const next of [
    "//remote.test",
    "https://remote.test",
    "/%2fremote.test",
    "/%5Cremote.test",
    "/.//remote.test",
    "/x/..//remote.test",
    "/sign-in",
    "/auth/callback",
    "/%00",
    "/%zz",
    ["/admin"],
  ]) {
    assert.equal(safeAuthRedirect(next), "/account");
  }
  assert.equal(
    safeAuthRedirect("/admin/orders?filter=paid"),
    "/admin/orders?filter=paid",
  );
});

test("OAuth and email callbacks keep the intended admin destination and reject external redirects", async () => {
  const { GET } = load("app/auth/callback/route.ts", {
    "@/lib/supabase/auth-server": {
      getSupabaseAuthServerClient: async () => ({ auth: {
        exchangeCodeForSession: async () => ({ error: null }),
        verifyOtp: async () => ({ error: null }),
      } }),
    },
  });
  for (const credentials of ["code=fixture", "type=email&token_hash=fixture"]) {
    for (const [next, destination] of [
      ["/admin/orders/reconciliation?filter=paid", "/admin/orders/reconciliation?filter=paid"],
      ["/admin/users", "/admin/users"],
      ["/.//elsewhere.test", "/account"],
      ["https://elsewhere.test", "/account"],
    ]) {
      const result = await GET(new Request(origin + "/auth/callback?" + credentials + "&next=" + encodeURIComponent(next)));
      assert.equal(result.headers.get("location"), origin + destination);
      assert.equal(result.headers.get("cache-control"), "private, no-store");
    }
  }
});

test("roles use verified Auth data only, legacy revocation wins, and requests never share an actor", async () => {
  const h = session(null);
  const auth = load("lib/admin-auth.ts", h.mocks);
  assert.equal(
    auth.roleForUser({ ...customer, app_metadata: { role: "super_admin" } }),
    "customer",
  );
  assert.equal(auth.roleForUser(owner), "super_admin");
  assert.equal(auth.roleForUser({ ...owner, deleted_at: new Date().toISOString() }), "customer");
  assert.equal(auth.roleForUser({ ...staff, banned_until: "2999-12-12T00:00:00Z" }), "customer");
  const legacy = { id: randomUUID(), app_metadata: {} };
  process.env.ADMIN_USER_IDS = legacy.id;
  try {
    assert.equal(auth.roleForUser(legacy), "admin");
    legacy.app_metadata.role = "customer";
    assert.equal(auth.roleForUser(legacy), "customer");
  } finally {
    process.env.ADMIN_USER_IDS = "";
  }
  const guarded = auth.withAdminApi(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Response.json(await auth.requireAdmin());
  });
  // Each request obtains a new Auth client with its own cookie snapshot.
  h.mocks["@/lib/supabase/auth-server"].getSupabaseAuthServerClient = async () => {
    const user = h.user;
    return { auth: { getUser: async () => { h.checks++; return { data: { user } }; } } };
  };
  const results = await Promise.all([owner, customer, staff, null].map(user => {
    h.user = user;
    return guarded();
  }));
  assert.deepEqual(
    results.map((response) => response.status),
    [200, 403, 200, 401],
  );
  assert.equal((await results[0].json()).id, owner.id);
  assert.equal((await results[2].json()).id, staff.id);
  assert.equal(h.checks, 4);
});

function management() {
  const h = session(owner);
  const target = structuredClone(customer);
  const entries = [],
    writes = [];
  h.db = {
    auth: {
      admin: {
        getUserById: async (id) => ({
          data: { user: id === target.id ? target : null },
        }),
        updateUserById: async (id, patch) => {
          assert.equal(id, target.id);
          assert.deepEqual(Object.keys(patch), ["app_metadata"]);
          assert.deepEqual(Object.keys(patch.app_metadata).sort(), [
            "bi_admin_operation",
            "role",
          ]);
          writes.push(patch);
          if (h.failAuth) throw new Error("private-data");
          Object.assign(target.app_metadata, patch.app_metadata);
          return { data: { user: target } };
        },
      },
    },
    rpc: async (name, args) => {
      if (name === "website_admin_allow") return { data: !h.throttled };
      if (name === "website_admin_find")
        return { data: args.p_email === target.email ? target.id : null };
      if (name === "website_admin_begin") {
        if (h.failLog) return { error: new Error("private-data") };
        entries.push(args);
        if (args.p_target !== target.id) return { data: { result: "missing" } };
        if (args.p_email !== target.email || !target.email_confirmed_at)
          return { data: { result: "failed" } };
        const same =
          (args.p_action === "grant") ===
          (target.app_metadata.role === "admin");
        return {
          data: {
            result: same ? "unchanged" : "pending",
            operation: randomUUID(),
          },
        };
      }
      if (name === "website_admin_resolve") return { data: "failed" };
      throw new Error("unexpected RPC");
    },
  };
  const { GET, PATCH } = load("app/api/admin/users/route.ts", h.mocks);
  const { POST } = load("app/api/admin/users/search/route.ts", h.mocks);
  const change = (action, extra, from) =>
    PATCH(
      request(
        "PATCH",
        { action, id: target.id, email: target.email, ...extra },
        from,
      ),
    );
  return {
    h,
    target,
    entries,
    writes,
    change,
    search: (email) => POST(request("POST", { email })),
    GET,
    PATCH,
  };
}

test("admins cannot use any management endpoint, even with a spoofed actor", async () => {
  const { h, GET, search, change, writes } = management();
  h.user = staff;
  assert.equal((await GET(request("GET"))).status, 403);
  assert.equal((await search(customer.email)).status, 403);
  for (const action of ["grant", "revoke"])
    assert.equal((await change(action, { actorId: owner.id })).status, 403);
  assert.equal(h.privileged, 0);
  assert.equal(writes.length, 0);
});

test("exact email search projects a minimal account and fails safely for unverified or missing accounts", async () => {
  const { target, search, change, writes } = management();
  const res = await search(" TEST@EXAMPLE.TEST ");
  const data = await res.json();
  assert.equal(data.role, "customer");
  assert.equal(data.name, "Fixture");
  assert.equal(data.verified, true);
  assert.doesNotMatch(
    JSON.stringify(data),
    /private-data|metadata|provider|identity|token/,
  );
  assert.equal((await search("unknown@example.test")).status, 404);
  for (const email of [
    null,
    "bad",
    "foo@bar",
    ".first@example.test",
    "a@invalid..test",
    "a\0@example.test",
  ]) {
    assert.equal((await search(email)).status, 400);
  }
  target.email_confirmed_at = null;
  assert.equal((await (await search(target.email)).json()).verified, false);
  assert.equal((await change("grant")).status, 409);
  assert.equal(writes.length, 0);
});

test("grant and revoke keep the same session and customer record, preserve metadata and audit the verified actor", async () => {
  const { h, entries, writes, target, change } = management();
  const auth = load("lib/admin-auth.ts", h.mocks);
  const guarded = auth.withAdminApi(async () => Response.json({ ok: true }));
  for (const action of ["grant", "revoke"]) {
    h.user = owner;
    assert.deepEqual(await (await change(action)).json(), { changed: true });
    assert.deepEqual(await (await change(action)).json(), { changed: false });
    assert.equal(entries.at(-1).p_actor, owner.id);
    assert.equal(entries.at(-1).p_target, customer.id);
    h.user = target;
    assert.equal((await guarded()).status, action === "grant" ? 200 : 403);
    assert.equal(target.id, customer.id);
    assert.equal(target.email, customer.email);
    assert.equal(target.app_metadata.other, 42);
  }
  assert.equal(writes.length, 2);
  assert.equal(h.checks, 6);
});

test("the server rejects tampering, owner changes, CSRF and stale confirmations", async () => {
  const { writes, change, PATCH } = management();
  for (const id of [owner.id, otherOwner.id.toUpperCase()]) {
    for (const action of ["grant", "revoke"])
      assert.equal((await change(action, { id })).status, 403);
  }
  assert.equal(
    (await change("grant", {}, "https://elsewhere.test")).status,
    403,
  );
  assert.equal((await change("promote")).status, 400);
  assert.equal((await change("grant", { id: "broken" })).status, 400);
  assert.equal(
    (await change("grant", { email: "changed@example.test" })).status,
    409,
  );
  assert.equal((await change("grant", { id: randomUUID() })).status, 404);
  for (const field of ["actorId", "role", "app_metadata", "user_metadata"]) {
    assert.equal((await change("grant", { [field]: owner.id })).status, 400);
  }
  assert.equal(
    (await PATCH(request("PATCH", { payload: "x".repeat(3000) }))).status,
    400,
  );
  assert.equal(writes.length, 0);
});

test("rate limits, unavailable audit and Auth errors do not leak diagnostics or claim success", async () => {
  const { h, search, change, writes } = management();
  h.throttled = true;
  assert.equal((await search(customer.email)).status, 429);
  assert.equal((await change("grant")).status, 429);
  h.throttled = false;
  h.failLog = true;
  assert.equal((await change("grant")).status, 503);
  assert.equal(writes.length, 0);
  h.failLog = false;
  h.failAuth = true;
  const failed = await change("grant");
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /private-data/);
  h.error = { status: 503, message: "private-data" };
  const unavailable = await search(customer.email);
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private-data/);
});
