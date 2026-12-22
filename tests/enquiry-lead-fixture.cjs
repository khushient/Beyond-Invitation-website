// In-memory PostgreSQL with the same privileges as the Supabase roles used by these RPCs.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

async function leadDatabase(t, staff, owner) {
  const { PGlite } = require(process.env.ADMIN_PGLITE_PATH);
  const db = new PGlite();
  t.after(() => db.close());
  const migrate = (file) =>
    db.exec(readFileSync("supabase/migrations/" + file + ".sql", "utf8"));
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text);
    set timezone='America/Los_Angeles';
  `);
  await db.query(
    "insert into auth.users values ($1,'staff@example.test'), ($2,'owner@example.test')",
    [staff, owner],
  );
  await migrate("20261121_website_contact_enquiries");
  await migrate("20261202_design_consultation_enquiries");
  await migrate("20261222_contact_enquiry_summary");
  const install = () => migrate("20261222120000_enquiry_leads");
  const scalar = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0].value;
  const client = {
    async rpc(name, args = {}) {
      const allowed = [
        "website_contact_enquiry_summary",
        "website_enquiry_inbox",
        "website_enquiry_history",
        "website_enquiry_change_status",
      ];
      assert.ok(allowed.includes(name));
      const named = Object.keys(args)
        .map((key, i) => key + " => $" + (i + 1))
        .join(",");
      try {
        const values = Object.values(args).map((v) =>
          v && typeof v === "object" ? JSON.stringify(v) : v,
        );
        return {
          data: await scalar(
            "select public." + name + "(" + named + ") as value",
            values,
          ),
        };
      } catch (error) {
        return { error };
      }
    },
  };
  return { db, install, scalar, client };
}
module.exports = { leadDatabase };
