// Local, in-memory PostgreSQL only. See docs/ADMIN_ACCESS_SETUP.md for the isolated dependency.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

async function check(db) {
  const owner = randomUUID(),
    staff = randomUUID(),
    legacy = randomUUID(),
    unverified = randomUUID();
  process.env.SUPER_ADMIN_USER_IDS = owner;
  process.env.ADMIN_USER_IDS = legacy;
  const email = "staff@example.test";
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (
      id uuid primary key, email text, email_confirmed_at timestamptz, created_at timestamptz default now(),
      last_sign_in_at timestamptz, raw_app_meta_data jsonb default '{"provider":"google","other":42}',
      raw_user_meta_data jsonb default '{"role":"admin"}', is_anonymous boolean default false,
      is_sso_user boolean default false, deleted_at timestamptz, banned_until timestamptz
    );
    insert into auth.users (id, email, email_confirmed_at)
      select gen_random_uuid(), i || '@example.test', now() from generate_series(1, 2000) i;
    insert into auth.users (id, email, email_confirmed_at) values
      ('${owner}', 'owner@example.test', now()), ('${staff}', '${email}', now()),
      ('${legacy}', 'legacy@example.test', now()), ('${unverified}', 'new@example.test', null);
    update auth.users set raw_app_meta_data = '{"role":"admin"}' where email = '1@example.test';
  `);
  await db.exec(
    readFileSync("supabase/migrations/20261221_admin_access.sql", "utf8"),
  );
  const scalar = async (query, params = []) =>
    (await db.query(query, params)).rows[0]?.value;
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec("set role " + role);
    for (const table of ["members", "limits", "access_log"]) {
      await assert.rejects(
        db.query("select * from public.website_admin_" + table),
        /permission denied/,
      );
    }
    if (role !== "service_role") {
      await assert.rejects(
        db.query("select public.website_admin_find('staff@example.test')"),
        /permission denied/,
      );
      assert.equal(
        await scalar(`select count(*)::int as value from pg_proc where proname like 'website_admin_%'
        and has_function_privilege(current_user, oid, 'execute')`),
        0,
      );
    }
    await db.exec("reset role");
  }

  const user = async (id) =>
    scalar(
      `select jsonb_build_object('id',id,'email',email,
    'app_metadata',raw_app_meta_data,'user_metadata',raw_user_meta_data,
    'email_confirmed_at',email_confirmed_at,'created_at',created_at) as value from auth.users where id=$1`,
      [id],
    );
  let networkLoss = false,
    writes = 0,
    rejectChange = false;
  const service = {
    async rpc(name, args) {
      assert.match(
        name,
        /^website_admin_(allow|begin|resolve|directory|find)$/,
      );
      const keys = Object.keys(args);
      const named = keys.map((key, i) => key + " => $" + (i + 1)).join(",");
      await db.exec("set role service_role");
      try {
        return {
          data: await scalar(
            "select public." + name + "(" + named + ") as value",
            Object.values(args),
          ),
        };
      } finally {
        await db.exec("reset role");
      }
    },
    auth: {
      admin: {
        getUserById: async (id) => ({ data: { user: await user(id) } }),
        async updateUserById(id, patch) {
          writes++;
          assert.deepEqual(Object.keys(patch), ["app_metadata"]);
          assert.deepEqual(Object.keys(patch.app_metadata).sort(), [
            "bi_admin_operation",
            "role",
          ]);
          if (rejectChange)
            await db.query(
              "update auth.users set email_confirmed_at=null where id=$1",
              [id],
            );
          await db.query(
            "update auth.users set raw_app_meta_data=raw_app_meta_data || $1::jsonb where id=$2",
            [JSON.stringify(patch.app_metadata), id],
          );
          if (networkLoss) throw new Error("Response lost after commit");
          return { data: { user: await user(id) } };
        },
      },
    },
  };
  let session = owner;
  const mocks = {
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => service },
    "@/lib/supabase/auth-server": {
      getSupabaseAuthServerClient: async () => ({
        auth: {
          getUser: async () => ({ data: { user: await user(session) } }),
        },
      }),
    },
  };
  const api = load("app/api/admin/users/route.ts", mocks);
  const search = load("app/api/admin/users/search/route.ts", mocks);
  const auth = load("lib/admin-auth.ts", mocks);
  const request = (body, method = "PATCH") =>
    new Request("https://example.test/api/admin/users", {
      method,
      headers: {
        origin: "https://example.test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const directory = async (params = "") =>
    (
      await api.GET(
        new Request("https://example.test/api/admin/users" + params),
      )
    ).json();
  const change = (action, id = staff, address = email) =>
    api.PATCH(request({ id, email: address, action }));
  assert.equal((await directory()).total, 3);
  assert.equal((await directory()).superAdmins, 1);
  const preview = await (
    await search.POST(request({ email: email.toUpperCase() }, "POST"))
  ).json();
  assert.equal(preview.id, staff);
  assert.equal(preview.role, "customer");
  assert.equal(
    (await change("grant", unverified, "new@example.test")).status,
    409,
  );
  assert.equal(
    (await change("grant", staff, "wrong@example.test")).status,
    409,
  );
  assert.equal(
    (await change("grant", owner, "owner@example.test")).status,
    403,
  );
  assert.equal(writes, 0);
  assert.equal((await change("grant")).status, 200);
  assert.equal((await (await change("grant")).json()).changed, false);
  assert.equal(writes, 1);
  const filtered = await directory("?q=STAFF");
  assert.equal(filtered.total, 4);
  assert.equal(filtered.matching, 1);
  assert.ok(filtered.users[0].adminSince);
  assert.equal(filtered.history[1].actorId, owner);
  assert.equal(filtered.history[1].targetId, staff);
  assert.equal(filtered.history[1].targetEmail, email);
  assert.equal(filtered.history[1].actorEmail, "owner@example.test");
  assert.equal(filtered.history[1].result, "succeeded");
  session = staff;
  assert.equal(await auth.getCurrentUserRole(), "admin");
  assert.equal((await change("revoke")).status, 403);
  session = owner;
  networkLoss = true;
  assert.equal((await change("revoke")).status, 200);
  networkLoss = false;
  session = staff;
  assert.equal(await auth.getCurrentUserRole(), "customer");
  assert.equal((await user(staff)).app_metadata.other, 42);
  session = owner;
  assert.equal((await (await change("revoke")).json()).changed, false);
  assert.equal(
    (await change("grant", legacy, "legacy@example.test")).status,
    200,
  );
  const migrated = (await directory("?q=legacy")).users[0];
  assert.equal(migrated.legacy, false);
  assert.equal(migrated.adminSince, null);
  assert.equal(
    (await change("revoke", legacy, "legacy@example.test")).status,
    200,
  );
  assert.equal(auth.roleForUser(await user(legacy)), "customer");
  rejectChange = true;
  assert.equal((await change("grant")).status, 503);
  assert.equal((await directory()).history[0].result, "failed");
  assert.equal((await user(staff)).app_metadata.role, "customer");
  assert.equal(
    await scalar("select count(*)::int as value from auth.users"),
    2004,
  );
  assert.equal(
    await scalar(
      "select count(*)::int as value from public.website_admin_access_log where expected_email is not null",
    ),
    0,
  );
  const start = () =>
    service.rpc("website_admin_begin", {
      p_actor: owner,
      p_target: legacy,
      p_email: "legacy@example.test",
      p_action: "grant",
      p_owners: [owner],
      p_legacy: [legacy],
    });
  const pending = (await start()).data;
  assert.equal(pending.result, "pending");
  assert.equal((await start()).data.result, "busy");
  await db.query(
    "update public.website_admin_access_log set requested_at=now()-interval '3 minutes' where operation_id=$1",
    [pending.operation],
  );
  assert.equal((await directory()).history.at(-1).result, "failed");
  await assert.rejects(
    db.query(
      `update auth.users set raw_app_meta_data = jsonb_build_object('provider','google','other',42,
    'role','admin','bi_admin_operation',$1::text) where id=$2`,
      [pending.operation, legacy],
    ),
    /could not be verified/,
  );
  const signup = randomUUID();
  await db.query("insert into auth.users(id,email) values($1,'signup@example.test')", [signup]);
  assert.equal(auth.roleForUser(await user(signup)), "customer");
  await db.query("update auth.users set raw_user_meta_data = '{\"role\":\"super_admin\"}' where id=$1", [signup]);
  assert.equal(auth.roleForUser(await user(signup)), "customer");
  // Imported admins also appear even when they span more than a page.
  await db.query("update auth.users set raw_app_meta_data = raw_app_meta_data || '{\"role\":\"admin\"}'::jsonb where email in (select i || '@example.test' from generate_series(2,25) i)");
  const page2 = await directory("?page=2");
  assert.equal(page2.total, 26);
  assert.equal(page2.users.length, 6);
  assert.equal(page2.users.some(u => u.role === "customer"), false);
  assert.equal((await directory("?q=owner")).matching, 1);
  assert.equal((await directory("?q=owner")).total, 26);
  // A new minute can start while the test runs. Test one complete window.
  let attempts;
  do {
    const minute = Math.floor(Date.now() / 60000);
    attempts = [];
    const actor = randomUUID();
    for (let i = 0; i < 31; i++) {
      const allowed = await service.rpc("website_admin_allow", { p_actor: actor, p_kind: "search" });
      attempts.push(allowed.data);
    }
    if (minute === Math.floor(Date.now() / 60000)) break;
  } while (true);
  assert.ok(attempts.slice(0, 30).every(Boolean));
  assert.equal(attempts[30], false);
}

test("admin SQL protects directory and audit, handles races, lost responses and revocations", {
  skip: process.env.ADMIN_PGLITE_PATH ? false : "Set ADMIN_PGLITE_PATH for isolated Postgres verification",
}, async () => {
  const { PGlite } = require(process.env.ADMIN_PGLITE_PATH);
  const db = new PGlite();
  try {
    await check(db);
  } finally {
    await db.close();
  }
});
