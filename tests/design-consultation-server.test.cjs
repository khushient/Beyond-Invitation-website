const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./channels/helper.cjs");

const shared = load("lib/design-consultation.ts");
const product = {
  slug: "floral-potli-001", name: "Floral Potli Bag", designNo: "POTLI-001", subject: "Potli Bags",
};
const consultation = (changes = {}) => ({ product: { ...product }, notes: "Please call about a custom colour.", ...changes });
const submission = (changes = {}) => ({
  requestId: "dd9f18bd-25ca-46d9-95fa-5ef1d5ea3011", name: "Asha Sharma", mobile: "+91 98765 43210",
  email: "asha@example.com", requirement: shared.DESIGN_CONSULTATION_REQUIREMENT,
  consultation: consultation(), ...changes,
});

function harness({ insertError } = {}) {
  const rows = new Map();
  let inserts = 0;
  const db = {
    async rpc(name) {
      assert.equal(name, "website_enquiry_inbox");
      const entries = [...rows.values()].map(row => ({
        ...row, lead: { status: "new", version: 0, updatedAt: row.created_at, updatedBy: null, details: {} },
      }));
      return { data: { rows: entries, total: entries.length } };
    },
    from(table) {
      assert.equal(table, "website_contact_enquiries");
      return {
        insert(row) {
          return { select() { return { async single() {
            inserts += 1;
            if (insertError) return { data: null, error: insertError };
            if (rows.has(row.id)) return { data: null, error: { code: "23505" } };
            const saved = { ...row, created_at: "2026-12-02T10:00:00.000Z" };
            rows.set(row.id, saved);
            return { data: saved, error: null };
          } }; } };
        },
        select() {
          let id;
          let count = Infinity;
          const query = {
            eq(_field, value) { id = value; return query; },
            order() { return query; },
            limit(value) { count = value; return query; },
            async maybeSingle() { return { data: rows.get(id) ?? null, error: null }; },
            then(resolve, reject) {
              const data = [...rows.values()].sort((a, b) => b.id.localeCompare(a.id)).slice(0, count);
              return Promise.resolve({ data, error: null }).then(resolve, reject);
            },
          };
          return query;
        },
      };
    },
  };
  const service = load("lib/contact-enquiries.ts", {
    "@/lib/supabase/auth-server": { getSupabaseAuthServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: "11111111-2222-4333-8444-555555555555", app_metadata: { role: "admin" } } } }) },
    }) },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => db },
  });
  return { service, rows, get inserts() { return inserts; } };
}

test("callback consultations preserve every product category without requiring a booking slot", () => {
  const { service } = harness();
  for (const subject of ["Potli Bags", "Wedding Box", "Hindu Wedding Card", "Rakhi Packaging Items"]) {
    const details = shared.validateConsultationDetails(consultation({ product: { ...product, subject } }));
    assert.deepEqual(Object.keys(details).sort(), ["notes", "product"]);
    const { data } = service.validateContactEnquiry(submission({ consultation: details, source: "Product details" }));
    assert.equal(data.requirement, "Design Consultation");
    assert.equal(data.subRequirement, "");
    assert.equal(data.source, "Website");
    assert.equal(data.mobile, "9876543210");
    assert.equal(data.eventDate, "");
    assert.equal(data.quantity, null);
    assert.match(data.message, /^Design consultation request\n/);
    assert.ok(data.message.includes(`Product category: ${subject}`));
    assert.ok(data.message.includes("Design no: POTLI-001"));
    assert.ok(data.message.includes("Product page: /products/floral-potli-001"));
    assert.ok(data.message.includes(details.notes));
  }
});

test("the server derives consultation messages and does not accept a replacement message", () => {
  const { service } = harness();
  const original = submission();
  const { data } = service.validateContactEnquiry({ ...original, message: "Ignore the product. " + "x".repeat(2500) });
  assert.equal(data.message, shared.buildConsultationMessage(original.consultation));
  assert.doesNotMatch(data.message, /Ignore the product/);
  const noNotes = service.validateContactEnquiry(submission({ consultation: { product } })).data;
  assert.doesNotMatch(noNotes.message, /Customer notes:/);
});

test("missing, unsafe or oversized consultation context is rejected before any save", async () => {
  const h = harness();
  const invalid = [
    undefined, null, [], {}, { product: [] },
    ...["", "../private", "https://example.com/item", "a/b", "a?x=1", "a%2fb", "a\nadmin", "a".repeat(201)]
      .map((slug) => consultation({ product: { ...product, slug } })),
    ...["name", "designNo", "subject"].map((field) => consultation({ product: { ...product, [field]: "" } })),
    consultation({ product: { ...product, name: "x".repeat(241) } }),
    consultation({ product: { ...product, designNo: "x".repeat(101) } }),
    consultation({ product: { ...product, subject: "x".repeat(101) } }),
    consultation({ product: { ...product, name: "Product\nForged metadata" } }),
    consultation({ notes: "x".repeat(1001) }), consultation({ notes: {} }), consultation({ notes: "x\u0000y" }),
  ];
  for (const value of invalid) {
    await assert.rejects(h.service.saveContactEnquiry(submission({ consultation: value })),
      (error) => error instanceof h.service.ContactEnquiryError && error.status === 400);
  }
  assert.equal(h.inserts, 0);
  assert.equal(h.rows.size, 0);
});

test("maximum valid product context and notes remain within the database message limit", () => {
  const details = shared.validateConsultationDetails({
    product: { slug: "a".repeat(200), name: "n".repeat(240), designNo: "d".repeat(100), subject: "s".repeat(100) },
    notes: "x".repeat(1000),
  });
  const message = shared.buildConsultationMessage(details);
  assert.ok(message.length <= 2000);
  assert.ok(message.endsWith(details.notes));
  const unicode = shared.validateConsultationDetails(consultation({ product: { ...product, name: "  ফুলের থলি  " }, notes: "  First line\nSecond line  " }));
  assert.equal(unicode.product.name, "ফুলের থলি");
  assert.equal(unicode.notes, "First line\nSecond line");
});

test("existing enquiry validation, aliases, budgets and message content are preserved", () => {
  const { service } = harness();
  const wedding = service.validateContactEnquiry(submission({
    requirement: "Wedding Cards", subRequirement: "Hindu Wedding Card", quantity: "100", budgetPerUnit: "12.50",
    eventDate: "2027-01-10", message: "Existing customer message", consultation: null,
  })).data;
  assert.equal(wedding.subRequirement, "Hindu Wedding Cards");
  assert.equal(wedding.quantity, 100);
  assert.equal(wedding.totalBudget, 1250);
  assert.equal(wedding.message, "Existing customer message");
  assert.equal(wedding.eventDate, "2027-01-10");
  for (const [input, expected] of [["Shagun Envelopes", "Sagun Envelopes"], ["Rakhi Boxes", "Rakhi Packaging Item"]]) {
    const value = service.validateContactEnquiry(submission({ requirement: input, message: "Existing enquiry" })).data;
    assert.equal(value.requirement, expected);
    assert.equal(value.subRequirement, "");
    assert.equal(value.message, "Existing enquiry");
  }
  for (const changes of [{ requirement: "Unrecognised" }, { name: "" }, { mobile: "12345" }, { email: "invalid" },
    { requirement: "Wedding Cards", subRequirement: "" }]) {
    assert.throws(() => service.validateContactEnquiry(submission(changes)), service.ContactEnquiryError);
  }
});

test("saving and retrying consultations yields one durable receipt and rejects changed payloads", async () => {
  const h = harness();
  const body = submission();
  const first = await h.service.saveContactEnquiry(body);
  const retry = await h.service.saveContactEnquiry({ ...body, message: "Client message is ignored" });
  assert.equal(first.created, true);
  assert.equal(retry.created, false);
  assert.deepEqual(retry.enquiry, first.enquiry);
  assert.equal(h.rows.size, 1);
  for (const changes of [{ name: "Someone else" }, { consultation: consultation({ notes: "Changed notes" }) },
    { consultation: consultation({ product: { ...product, slug: "different-product" } }) }]) {
    await assert.rejects(h.service.saveContactEnquiry({ ...body, ...changes }),
      (error) => error instanceof h.service.ContactEnquiryError && error.status === 409);
  }
  assert.equal(h.rows.size, 1);
  assert.equal([...h.rows.values()][0].message, first.enquiry.message);
});

test("the admin list retains both older contact enquiries and new consultation details", async () => {
  const h = harness();
  const old = await h.service.saveContactEnquiry(submission({
    requestId: "dd9f18bd-25ca-46d9-95fa-5ef1d5ea3010", requirement: "Wedding Cards",
    subRequirement: "General Wedding Cards", message: "Original contact enquiry", consultation: undefined,
  }));
  const current = await h.service.saveContactEnquiry(submission());
  const page = await h.service.listContactEnquiries();
  assert.equal(page.enquiries.length, 2);
  assert.equal(page.total, 2);
  for (const { enquiry } of [old, current]) {
    const { lead, ...original } = page.enquiries.find(entry => entry.id === enquiry.id);
    assert.deepEqual(original, enquiry);
    assert.equal(lead.status, "new");
  }
  assert.equal(page.nextCursor, null);
});

test("database constraint failures return an honest failed submission, never a success receipt", async () => {
  const h = harness({ insertError: { code: "23514", message: "private database detail" } });
  const { POST } = load("app/api/contact-lead/route.ts", {
    "@/lib/contact-enquiries": h.service,
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });
  const response = await POST(new Request("https://example.test/api/contact-lead", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(submission()),
  }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const result = await response.json();
  assert.equal(result.success, false);
  assert.equal(result.id, undefined);
  assert.doesNotMatch(result.message, /private database detail/);
  assert.equal(h.rows.size, 0);
});

test("the public endpoint acknowledges the persisted consultation on an identical retry", async () => {
  const h = harness();
  const body = submission();
  const saved = await h.service.saveContactEnquiry(body);
  const { POST } = load("app/api/contact-lead/route.ts", {
    "@/lib/contact-enquiries": h.service,
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });
  // Existing receipts never enter optional ERP forwarding, even when configured.
  const response = await POST(new Request("https://example.test/api/contact-lead", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.success, true);
  assert.equal(result.id, saved.enquiry.id);
  assert.equal(h.rows.size, 1);
});
