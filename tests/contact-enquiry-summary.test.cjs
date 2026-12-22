const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

const empty = {
  total: 0, today: 0, todayChange: null, lastSevenDays: 0, lastSevenDaysChange: null,
  designConsultations: 0, consultationShare: null, upcomingEvents: 0,
};
const updatedAt = "2027-01-01T10:15:00+05:30";
const query = "select public.website_contact_enquiry_summary() as summary";

test("summary gates database access, ignores list filters and only returns valid aggregates", async () => {
  const owner = { id: "11111111-2222-4333-8444-555555555555", app_metadata: {} };
  const admin = { id: "22222222-2222-4333-8444-555555555555", app_metadata: { role: "admin" } };
  const customer = { ...admin, app_metadata: { role: "customer" } };
  process.env.SUPER_ADMIN_USER_IDS = owner.id;
  let user = null;
  let result = { data: { ...empty, updatedAt, email: "private@example.test" } };
  const calls = [];
  const mocks = {
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user } }) },
    }) },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => ({
      rpc: async (...args) => { calls.push(args); return result; },
    }) },
  };
  const route = load("app/api/admin/contact-enquiries/summary/route.ts", mocks);
  const service = load("lib/contact-enquiries.ts", mocks);
  const read = async (actor, status) => {
    user = actor;
    const response = await route.GET(new Request("https://example.test/api/admin/contact-enquiries/summary?cursor=bad&requirement=other"));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  };
  for (const [actor, status] of [[null, 401], [customer, 403]]) {
    assert.ok((await read(actor, status)).error);
    await assert.rejects(service.getContactEnquirySummary(), { status });
  }
  assert.deepEqual(calls, []);
  for (const actor of [admin, owner]) {
    assert.deepEqual(await read(actor, 200), { ...empty, updatedAt });
  }
  assert.deepEqual(calls, [["website_contact_enquiry_summary"], ["website_contact_enquiry_summary"]]);
  for (result of [
    { error: { message: "private@example.test" } },
    { data: null },
    { data: { ...empty, updatedAt, today: -1 } },
    { data: { ...empty, updatedAt, lastSevenDaysChange: Infinity } },
    { data: { ...empty, updatedAt: "no timestamp" } },
  ]) {
    const error = await read(admin, 503);
    assert.ok(error.error);
    assert.doesNotMatch(JSON.stringify(error), /private@example|today|updatedAt/);
  }
});

test("restricted SQL counts all rows, compares equivalent IST windows and keeps event dates as dates", {
  skip: process.env.ADMIN_PGLITE_PATH ? false : "Set ADMIN_PGLITE_PATH for in-memory PostgreSQL",
}, async (t) => {
  const { PGlite } = require(process.env.ADMIN_PGLITE_PATH);
  const db = new PGlite();
  t.after(() => db.close());
  const migration = name => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
  const sql = migration("20261222_contact_enquiry_summary");
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    set timezone = 'America/Los_Angeles';
  `);
  await db.exec(migration("20261121_website_contact_enquiries"));
  await db.exec(migration("20261202_design_consultation_enquiries"));
  await db.exec(sql);

  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.query(query), /permission denied/);
    await assert.rejects(db.query("select * from public.website_contact_enquiries"), /permission denied/);
    await db.exec("reset role");
  }
  async function summary() {
    await db.exec("set role service_role");
    try {
      const row = (await db.query(query)).rows[0].summary;
      return load("lib/contact-enquiry-summary.ts").readContactEnquirySummary(row);
    } finally {
      await db.exec("reset role");
    }
  }
  const initial = await summary();
  assert.deepEqual(initial, { ...empty, updatedAt: initial.updatedAt });
  assert.match(initial.updatedAt, /\+05:30$/);

  // Replace only the database clock inside this in-memory test. The production RPC accepts no arguments.
  const freeze = instant => db.exec(sql.replaceAll("statement_timestamp()", `timestamptz '${instant}'`));
  await freeze("2027-01-01 04:45:00Z");
  await db.exec(`
    insert into public.website_contact_enquiries (name, mobile, requirement, created_at, event_date)
    select 'Boundary', '9000000000', 'Sagun Envelopes', created, event_day from (values
      (timestamptz '2026-12-31 18:30:00Z', date '2027-01-01'),
      ('2027-01-01 08:00+05:30', '2027-01-30'),
      ('2027-01-01 09:00+05:30', '2027-01-31'),
      ('2027-01-01 10:15+05:30', '2026-12-31'),
      ('2026-12-31 00:00+05:30', null),
      ('2026-12-31 10:00+05:30', null),
      ('2026-12-31 10:15+05:30', null),
      ('2026-12-31 10:15:00.000001+05:30', null),
      ('2026-12-26 00:00+05:30', null),
      ('2026-12-25 10:15:00.000001+05:30', null),
      ('2026-12-25 10:15+05:30', null),
      ('2026-12-19 00:00+05:30', null),
      ('2026-12-18 23:59:59.999999+05:30', null)
    ) as input(created, event_day);
    insert into public.website_contact_enquiries (name, mobile, requirement, created_at)
    select 'Prior', '9000000000', 'Rakhi Packaging Item', '2026-12-21 10:00Z' from generate_series(1, 9);
    insert into public.website_contact_enquiries (name, mobile, requirement, sub_requirement, created_at, event_date)
    select 'Older', '9000000000',
           case when n <= 500 then 'Design Consultation' else 'Wedding Cards' end,
           case when n <= 500 then '' else 'General Wedding Cards' end,
           '2025-01-01 00:00Z', case when n = 501 then date '2027-01-02' end
    from generate_series(1, 1478) n;
  `);
  // Four today vs three yesterday. Nine over seven days vs eleven in the prior window.
  assert.deepEqual(await summary(), {
    total: 1500, today: 4, todayChange: 33.3, lastSevenDays: 9, lastSevenDaysChange: -18.2,
    designConsultations: 500, consultationShare: 33.3, upcomingEvents: 3, updatedAt,
  });

  await freeze("2024-02-29 18:30:00Z");
  await db.exec(`
    truncate public.website_contact_enquiries;
    insert into public.website_contact_enquiries (name, mobile, requirement, created_at, event_date) values
      ('Leap day', '9000000000', 'Sagun Envelopes', '2024-02-29 18:29:59.999999Z', '2024-02-29'),
      ('Midnight', '9000000000', 'Sagun Envelopes', '2024-02-29 18:30Z', '2024-03-01');
  `);
  assert.deepEqual(await summary(), {
    ...empty, total: 2, today: 1, lastSevenDays: 2, consultationShare: 0, upcomingEvents: 1,
    updatedAt: "2024-03-01T00:00:00+05:30",
  });
  await freeze("2024-03-01 18:30:00Z");
  assert.equal((await summary()).todayChange, -100);
});
