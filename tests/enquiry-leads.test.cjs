const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { leadDatabase } = require("./enquiry-lead-fixture.cjs");
const { load } = require("./channels/helper.cjs");

const origin = "https://example.test";
const base = origin + "/api/admin/contact-enquiries";
const admin = { id: randomUUID(), app_metadata: { role: "admin" } };
const owner = { id: randomUUID(), app_metadata: {} };
const customer = { id: randomUUID(), app_metadata: { role: "customer" } };
process.env.SUPER_ADMIN_USER_IDS = owner.id;
const change = (status, version = 0, details = {}) => ({ status, version, details, operationId: randomUUID() });

function api(user, client) {
  const mocks = {
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user } }) },
    }) },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => client },
  };
  const route = name => load("app/api/admin/contact-enquiries/" + name + "route.ts", mocks);
  const inbox = route(""), patch = route("[id]/status/"), history = route("[id]/status-history/");
  const params = id => ({ params: Promise.resolve({ id }) });
  const check = async (res, status) => {
    const data = await res.json();
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.status, status, JSON.stringify(data).slice(0, 200));
    return data;
  };
  return {
    inbox: async (filters = {}, code = 200) => check(await inbox.GET(new Request(base + "?" + new URLSearchParams(filters))), code),
    history: async (id, before = "", code = 200) => check(await history.GET(new Request(base + "/" + id + "/status-history" + (before ? "?before=" + before : "")), params(id)), code),
    patch: async (id, body, code = 200, site = origin) => check(await patch.PATCH(new Request(base + "/" + id + "/status", {
      method: "PATCH", headers: { origin: site, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }), params(id)), code),
  };
}

test("lead routes deny non-staff, reject spoofed identity and validate every conditional field before RPC", async () => {
  const id = randomUUID();
  let calls = 0;
  const db = { rpc() { calls++; throw Error("unexpected"); } };
  for (const [actor, code] of [[null, 401], [customer, 403]]) {
    const h = api(actor, db);
    await h.inbox({}, code);
    await h.history(id, "", code);
    await h.patch(id, change("interested"), code);
  }
  const h = api(admin, db);
  await h.patch(id, change("new"), 403, "https://other.test");
  await h.patch("invalid", change("interested"), 400);
  await h.inbox({ status: "unknown" }, 400);
  await h.inbox({ requirement: "unknown" }, 400);
  await h.inbox({ cursor: "bad" }, 400);
  await h.history(id, "-1", 400);
  const valid = { conversionDate: "2024-02-29", conversionChannel: "website" };
  for (const body of [
    "{", [], { ...change("contacted"), updatedBy: owner.id }, change("unreviewed"), change("toString"),
    change("new", -1), { ...change("lost"), operationId: "" }, change("lost"),
    change("lost", 0, { lostReason: "invented" }), change("lost", 0, { lostReason: "other", remarks: " " }),
    change("converted", 0, { conversionChannel: "phone" }), change("converted", 0, { conversionDate: "2025-12-11" }),
    change("converted", 0, { ...valid, conversionChannel: "sms" }), change("converted", 0, { ...valid, conversionDate: "2999-01-01" }),
    change("converted", 0, { ...valid, conversionDate: "2025-02-29" }), change("converted", 0, { ...valid, conversionValue: -1 }),
    change("quotation_sent", 0, { quotationDate: "2026-04-31" }), change("quotation_sent", 0, { quotationReference: "x".repeat(101) }),
    ...[-1, "1.001", "NaN", "1e4", true, null, "10000000000000"].map(quotationAmount => change("quotation_sent", 0, { quotationAmount })),
    change("new", 0, { remarks: "a".repeat(2001) }), change("contacted", 0, { lostReason: "price" }),
    change("new", 0, { reopenReason: "   " }), change("new", 0, { actor: admin.id }),
  ]) await h.patch(id, body, 400);
  await h.patch(id, change("lost", 0, { remarks: "x".repeat(17000) }), 413);
  assert.equal(calls, 0);
});

test("lead migration and API preserve history, enforce transitions and paginate the complete inbox", {
  skip: process.env.ADMIN_PGLITE_PATH ? false : "Set ADMIN_PGLITE_PATH for in-memory PostgreSQL",
}, async t => {
  const { db, install, scalar, client } = await leadDatabase(t, admin.id, owner.id);
  const old = randomUUID(), fresh = randomUUID();
  await db.query("insert into website_contact_enquiries (id,name,mobile,requirement) values ($1,'Historical','9000000000','Design Consultation')", [old]);
  await install();
  await db.exec(`
    insert into website_contact_enquiries(id,name,mobile,requirement,created_at)
      values ('${fresh}','Current','9000000000','Design Consultation','2020-01-01');
    insert into website_contact_enquiries(name,mobile,requirement,message,created_at)
      select 'Test '||i,'9000000000',case when i <= 55 then 'Sagun Envelopes' else 'Design Consultation' end,
      'Need 50%_off','2026-01-01' from generate_series(1,65) i;
  `);
  const records = () => scalar("select jsonb_agg(to_jsonb(e) order by id) as value from website_contact_enquiries e");
  const originals = await records();
  for (const role of ["anon","authenticated","service_role"]) {
    await db.exec("set role " + role);
    for (const table of ["website_enquiry_leads", "website_enquiry_status_history"]) {
      await assert.rejects(db.query("select * from " + table), /permission denied/);
      await assert.rejects(db.query("delete from " + table), /permission denied/);
      await assert.rejects(db.query("update " + table + " set version=1"), /permission denied/);
    }
    if (role !== "service_role") {
      assert.equal(await scalar("select count(*)::int as value from pg_proc where proname like 'website_enquiry_%' and has_function_privilege(current_user,oid,'execute')"), 0);
    }
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const h = api(admin, client), other = api(owner, client);
  const summary = async () => {
    const { updatedAt, ...data } = await scalar("select website_contact_enquiry_summary() as value");
    return data;
  };
  const kpis = await summary();
  assert.equal(kpis.total, 67);
  const historical = await h.inbox({ status: "unreviewed" });
  assert.equal(historical.total, 1);
  assert.equal(historical.enquiries[0].lead.status, null);
  assert.equal((await h.inbox({ status: "active" })).total, 66);
  assert.equal((await h.history(fresh)).lead.status, "new");
  await h.patch(randomUUID(), change("new"), 404);
  await h.history(randomUUID(), "", 404);
  const filters = { status: "new", q: "50%_OFF", requirement: "Sagun Envelopes" };
  const ids = new Set();
  let cursor;
  for (const expected of [25,25,5]) {
    const page = await h.inbox({ ...filters, ...(cursor ? { cursor } : {}) });
    assert.equal(page.total, 55);
    assert.equal(page.enquiries.length, expected);
    page.enquiries.forEach(e => ids.add(e.id));
    cursor = page.nextCursor;
  }
  assert.equal(cursor, null);
  assert.equal(ids.size, 55);
  assert.equal((await h.inbox({ q: "Shagun" })).total, 55);
  assert.equal((await h.inbox({ q: "Current", status: "new" })).enquiries[0].id, fresh);

  const quote = change("quotation_sent", 0, { quotationAmount: "125000.50", quotationReference: "Q-42", quotationDate: "2024-02-29" });
  const saved = await h.patch(old, quote);
  assert.equal(saved.lead.details.quotationAmount, 125000.5);
  assert.equal(saved.lead.updatedBy, "staff@example.test");
  assert.deepEqual(await h.patch(old, quote), saved);
  await other.patch(old, quote, 409);
  await h.patch(old, { ...quote, details: { quotationAmount: 25 } }, 409);
  assert.equal((await h.history(old)).entries.length, 1);
  assert.equal((await h.inbox({ status: "unreviewed" })).total, 0);
  await h.patch(old, change("interested", 1));
  await other.patch(old, change("converted", 2, {
    conversionChannel: "showroom", conversionDate: "2026-01-01", conversionValue: 0, orderReference: "OFFLINE-1", remarks: "Confirmed",
  }));
  assert.equal((await h.inbox({ q: "Historical", status: "converted" })).total, 1);
  await h.patch(old, change("lost", 3, { lostReason: "stock" }), 400);
  await h.patch(old, change("new", 3), 400);
  await h.patch(old, change("contacted", 3, { reopenReason: "Requested another design" }));
  const lost = change("lost", 4, { lostReason: "other", remarks: "Event moved abroad" });
  await h.patch(old, lost);
  assert.equal((await h.inbox({ status: "lost" })).total, 1);
  await h.patch(old, change("interested", 5, { reopenReason: "Customer returned" }));
  const history = await other.history(old);
  assert.deepEqual(history.entries.map(e => e.status), ["interested","lost","contacted","converted","interested","quotation_sent"]);
  assert.equal(history.entries[5].previousStatus, null);
  assert.equal(history.entries[5].details.quotationDate, "2024-02-29");
  assert.equal(history.entries[3].updatedBy, "owner@example.test");
  assert.equal(history.entries[3].details.conversionValue, 0);
  assert.equal(history.entries[1].details.remarks, "Event moved abroad");
  assert.equal(history.entries[0].details.reopenReason, "Customer returned");
  assert.equal(history.lead.details.lostReason, undefined);
  await h.patch(old, lost, 409);

  const concurrent = await Promise.all([
    h.patch(fresh, change("interested")),
    other.patch(fresh, change("quotation_sent"), 409),
  ]);
  assert.equal(concurrent[0].lead.version, 1);
  assert.match(concurrent[1].error, /reload/i);
  assert.equal((await h.history(fresh)).entries.length, 1);
  await db.exec(`
    reset role;
    create function public.fail_history() returns trigger language plpgsql as $$
      begin raise exception 'simulated audit failure'; end; $$;
    create trigger fail_history before insert on website_enquiry_status_history for each row execute function public.fail_history();
    set role service_role;
  `);
  const failed = await h.patch(fresh, change("lost",1,{ lostReason: "price" }), 503);
  assert.doesNotMatch(failed.error, /simulated/);
  const rolledBack = await h.history(fresh);
  assert.equal(rolledBack.lead.status, "interested");
  assert.equal(rolledBack.lead.version, 1);
  assert.equal(rolledBack.entries.length, 1);
  await db.exec("reset role; drop trigger fail_history on website_enquiry_status_history; set role service_role");
  for (let version = 1; version < 28; version++) {
    await h.patch(fresh, change(version % 2 ? "contacted" : "interested", version));
  }
  const first = await h.history(fresh);
  assert.equal(first.entries.length, 25);
  const rest = await h.history(fresh, first.nextBefore);
  assert.deepEqual(rest.entries.map(e => e.version), [3,2,1]);
  assert.equal(rest.nextBefore, null);
  assert.deepEqual(await records(), originals);
  assert.deepEqual(await summary(), kpis);
});
