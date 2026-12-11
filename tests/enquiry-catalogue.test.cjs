const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

const ORIGIN = "https://www.beyondinvitation.co.in";
const PUBLIC_FIELDS = [
  "productCode", "name", "slug", "description", "url", "imageUrl", "price",
  "currency", "hasPrice", "minOrderQty", "orderMultiple",
].sort();

function product(overrides = {}) {
  return {
    catalogId: "internal-id", itemCode: "AC-552", name: "Foil invitation",
    slug: "ac-552", description: "<p>A pastel blue invitation &amp; envelope.</p>",
    price: 125, mrp: 999, hasPrice: true, category: "wedding", emoji: "",
    images: ["/products/ac-552.jpg"], videos: [], itemGroup: "Wedding cards",
    erpName: "AC-552", subject: "Wedding Card", tags: [], stockStatus: "In Stock",
    minOrderQty: 50, orderMultiple: 25, gstPct: 18, updatedAt: "2026-12-01",
    supplier: { name: "PRIVATE SUPPLIER" }, supplierPrice: 15, internalCost: 5,
    credentials: "PRIVATE TOKEN", customerEmail: "PRIVATE CUSTOMER",
    ...overrides,
  };
}

function harness(rows = [product()], options = {}) {
  const calls = { catalogue: 0, allowance: 0 };
  const mocks = {
    "@/data/categories.json": require("../data/categories.json"),
    "@/lib/catalog": {
      fetchErpProductsBase: async () => {
        calls.catalogue++;
        if (options.error) throw options.error;
        return rows;
      },
    },
    "next/headers": { cookies: async () => ({ get: () => options.cookie ? { value: options.cookie } : undefined }) },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/site-config": {
      DEFAULT_OG_IMAGE: `${ORIGIN}/brand-logo.png`,
      getSiteUrl: () => ORIGIN,
      siteUrl: path => `${ORIGIN}${path}`,
    },
    "@/lib/enquiry-catalogue-rate-limit": {
      takeEnquiryCatalogueAllowance: () => { calls.allowance++; return options.allowed !== false; },
    },
    ...options.mocks,
  };
  const route = load("app/api/enquiry/catalogue/route.ts", mocks);
  const website = load("app/api/search/route.ts", mocks);
  return {
    calls,
    get: query => route.GET(new Request(`${ORIGIN}/api/enquiry/catalogue${query}`)),
    website: query => website.GET({ nextUrl: new URL(`${ORIGIN}/api/search${query}`) }),
  };
}

test("exact product codes lead enquiry results without changing existing website search ranking or shape", async () => {
  const titleMatch = product({ itemCode: "OTHER", erpName: "OTHER", slug: "title-match", name: "AC-552" });
  const exact = product();
  const h = harness([titleMatch, exact]);
  const response = await h.get("?q=%20ac-552%20&limit=1");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("vary"), "Cookie");
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["results"]);
  assert.deepEqual(body.results.map(row => row.productCode), ["AC-552"]);
  const original = await h.website("?q=AC-552");
  assert.equal(original.status, 200);
  assert.deepEqual((await original.json()).results, [titleMatch, exact]);
  assert.deepEqual(await (await h.website("?q=")).json(), { results: [] });
});

test("descriptive search reuses every-word matching and does not invent fallback products", async () => {
  const h = harness([
    product(),
    product({ itemCode: "BLUE", erpName: "BLUE", slug: "blue", description: "A blue floral card." }),
    product({ itemCode: "PINK", erpName: "PINK", slug: "pink", description: "A pastel pink card." }),
  ]);
  assert.deepEqual((await (await h.get("?q=pastel%20blue")).json()).results.map(row => row.productCode), ["AC-552"]);
  for (const query of ["unicorn-absent", "pastel green", "' OR 1=1 --"]) {
    const response = await h.get(`?q=${encodeURIComponent(query)}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { results: [] });
  }
});

test("missing, short, long, ambiguous or malformed inputs return 400 before catalogue access", async () => {
  const h = harness();
  const invalid = [
    "", "?q=", "?q=%20%20", "?q=a", `?q=${"a".repeat(101)}`,
    "?q=AC-552&q=OTHER", "?q=AC%00-552", "?q=pastel%0Ablue",
    ...["", "0", "-1", "11", "2.5", "5e0", "0x5", "NaN", "Infinity", "%205%20"].map(limit => `?q=AC-552&limit=${limit}`),
    "?q=AC-552&limit=5&limit=1",
  ];
  for (const query of invalid) {
    const response = await h.get(query);
    assert.equal(response.status, 400, query);
    const body = await response.json();
    assert.ok(body.error, query);
    assert.equal(Object.hasOwn(body, "results"), false, query);
  }
  assert.equal(h.calls.catalogue, 0);
});

test("query length accepts two through 100 trimmed Unicode characters", async () => {
  const h = harness();
  for (const query of ["ab", "a".repeat(100), "  AC-552  ", "🌸".repeat(100)]) {
    assert.equal((await h.get(`?q=${encodeURIComponent(query)}`)).status, 200);
  }
  assert.equal((await h.get(`?q=${encodeURIComponent("🌸")}`)).status, 400);
  assert.equal((await h.get(`?q=${encodeURIComponent("🌸".repeat(101))}`)).status, 400);
});

test("default and explicit result limits are applied after ranking", async () => {
  const rows = Array.from({ length: 12 }, (_, index) => product({
    itemCode: `CODE-${index}`, erpName: `CODE-${index}`, slug: `code-${index}`,
  }));
  const h = harness(rows);
  for (const [suffix, count] of [["", 5], ["&limit=1", 1], ["&limit=10", 10]]) {
    const body = await (await h.get(`?q=pastel%20blue${suffix}`)).json();
    assert.equal(body.results.length, count);
    assert.deepEqual(body.results.map(row => row.productCode), rows.slice(0, count).map(row => row.itemCode));
  }
});

test("results explicitly whitelist public fields and use canonical links and sourced plain descriptions", async () => {
  const h = harness();
  const body = await (await h.get("?q=AC-552")).json();
  const result = body.results[0];
  assert.deepEqual(Object.keys(result).sort(), PUBLIC_FIELDS);
  assert.deepEqual(result, {
    productCode: "AC-552", name: "Foil invitation", slug: "ac-552",
    description: "A pastel blue invitation & envelope.",
    url: `${ORIGIN}/products/ac-552`, imageUrl: `${ORIGIN}/products/ac-552.jpg`,
    price: 125, currency: "INR", hasPrice: true, minOrderQty: 50, orderMultiple: 25,
  });
  assert.doesNotMatch(JSON.stringify(body), /PRIVATE|supplier|internalCost|credentials|customerEmail|catalogId|erpName|gstPct|mrp/);
  const long = harness([product({ description: `<p>${"A blue floral design. ".repeat(30)}</p>` })]);
  const description = (await (await long.get("?q=AC-552")).json()).results[0].description;
  assert.ok(Array.from(description).length <= 240);
  assert.ok(description.startsWith("A blue floral design."));
  assert.doesNotMatch(description, /<[^>]+>/);
});

test("unknown and invalid prices remain null even when an MRP or stale hasPrice exists", async () => {
  for (const price of [0, null, undefined, -1, NaN, Infinity]) {
    const h = harness([product({ price, mrp: 999, hasPrice: true })]);
    const result = (await (await h.get("?q=AC-552")).json()).results[0];
    assert.equal(result.price, null);
    assert.equal(result.hasPrice, false);
    assert.equal(result.currency, "INR");
    assert.doesNotMatch(JSON.stringify(result), /free/i);
  }
  const priced = harness([product({ price: 125.5, hasPrice: false })]);
  const result = (await (await priced.get("?q=AC-552")).json()).results[0];
  assert.equal(result.price, 125.5);
  assert.equal(result.hasPrice, true);
});

test("unverified quantity values stay null without invented minimums or multiples", async () => {
  for (const value of [null, undefined, 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const h = harness([product({ minOrderQty: value, orderMultiple: value })]);
    const result = (await (await h.get("?q=AC-552")).json()).results[0];
    assert.equal(result.minOrderQty, null);
    assert.equal(result.orderMultiple, null);
  }
});

test("first valid public photo excludes videos, logos, private media and credential-bearing links", async () => {
  const unsafe = [
    "javascript:alert(1)", "data:image/png;base64,c2VjcmV0", "/private/files/design.jpg",
    "https://cdn.example/%70rivate/files/design.jpg", "https://user:secret@cdn.example/design.jpg",
    "https://cdn.example/storage/v1/object/sign/private/design.jpg?token=PRIVATE",
    "https://cdn.example/storage/v1/object/authenticated/private/design.jpg",
    "https://cdn.example/design.jpg?access_token=PRIVATE", "/products/design.mp4", "/logo.png",
    "http://localhost/photo.jpg", "http://127.0.0.1/photo.jpg", "http://10.0.0.2/photo.jpg",
    "http://[::1]/photo.jpg", "http://photos.internal/photo.jpg",
    "https://example.blob.core.windows.net/photos/photo.jpg?sv=2025-01-05&sig=PRIVATE",
  ];
  const publicPhoto = "https://cdn.example/storage/v1/object/public/products/design.jpg";
  const h = harness([product({ images: [...unsafe, publicPhoto, "/products/second.jpg"] })]);
  assert.equal((await (await h.get("?q=AC-552")).json()).results[0].imageUrl, publicPhoto);
  const noPhoto = harness([product({ images: unsafe })]);
  assert.equal((await (await noPhoto.get("?q=AC-552")).json()).results[0].imageUrl, null);
});

test("service failures return controlled 503 errors rather than empty matches or database details", async () => {
  const h = harness([], { error: new Error("PRIVATE DATABASE ERROR: secret=do-not-expose; select * from customers") });
  const response = await h.get("?q=AC-552");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json();
  assert.ok(body.error);
  assert.equal(Object.hasOwn(body, "results"), false);
  assert.doesNotMatch(JSON.stringify(body), /PRIVATE|secret|customers|select \*/i);
});

test("rate limiting returns 429 without reading the catalogue", async () => {
  const h = harness([], { allowed: false });
  const response = await h.get("?q=AC-552");
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.ok((await response.json()).error);
  assert.equal(h.calls.catalogue, 0);
});

test("request-cookie pricing uses the same reseller calculation as the existing search", async t => {
  const names = ["ERPNEXT_URL", "ERPNEXT_API_KEY", "ERPNEXT_API_SECRET"];
  const previous = names.map(name => process.env[name]);
  const originalFetch = globalThis.fetch;
  t.after(() => {
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
    globalThis.fetch = originalFetch;
  });
  process.env.ERPNEXT_URL = "https://erp.example.test";
  process.env.ERPNEXT_API_KEY = "synthetic-test-key";
  process.env.ERPNEXT_API_SECRET = "synthetic-test-secret";
  globalThis.fetch = async url => {
    assert.equal(new URL(url).origin, "https://erp.example.test");
    return Response.json({ data: [{ name: "internal-referral", reseller_code: "CODE1234", active: 1, margin_percent: 12.5 }] });
  };
  const h = harness([product({ price: 101 })], { cookie: "CODE1234" });
  const enquiry = (await (await h.get("?q=AC-552")).json()).results[0];
  const website = (await (await h.website("?q=AC-552")).json()).results[0];
  assert.equal(enquiry.price, 114);
  assert.equal(enquiry.price, website.price);
  assert.deepEqual(Object.keys(enquiry).sort(), PUBLIC_FIELDS);
});

// A small read-only PostgREST double runs the actual fallback visibility/pricing
// resolver, including its parameterized .in/.eq calls, without a live database.
function fakeDatabase(tables, calls) {
  return { from(table) {
    assert.ok(Object.hasOwn(tables, table), `Unexpected database table: ${table}`);
    let rows = tables[table];
    const builder = {
      select(columns) { calls.push({ table, method: "select", columns }); return this; },
      in(column, values) { calls.push({ table, method: "in", column, values }); rows = rows.filter(row => values.includes(row[column])); return this; },
      eq(column, value) { calls.push({ table, method: "eq", column, value }); rows = rows.filter(row => row[column] === value); return this; },
      or() { return this; },
      order() { return this; },
      range(from, to) { rows = rows.slice(from, to + 1); return this; },
      returns() { return Promise.resolve({ data: rows, error: null }); },
      then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); },
    };
    return builder;
  } };
}

test("shared catalogue excludes unpublished, inactive and photo-less products and uses only eligible selling website prices", async () => {
  const calls = [];
  const row = (id, extra = {}) => ({
    id, item_code: `internal-${id}`, design_no: id, slug: id.toLowerCase(),
    name: `Pastel blue ${id}`, description: "A pastel blue invitation.",
    price: 9999, mrp: 8888, image_url: `/products/${id}.jpg`, images: [], videos: [],
    subject: "Wedding Card", min_order_qty: null, order_multiple: null,
    updated_at: "2026-12-01", ...extra,
  });
  const rawRows = [row("AC-552"), row("UNPRICED"), row("HIDDEN"), row("INACTIVE"), row("NO-PHOTO", { image_url: null })];
  const items = rawRows.map(row => ({
    id: row.id, show_on_website: row.id !== "HIDDEN", is_active: row.id !== "INACTIVE",
    website_price_list_id: "selling", web_title: null, print_name: null,
  }));
  const price = (id, extra = {}) => ({
    id: `price-${id}`, item_id: id, price_list_id: "selling", company_id: "company",
    website_price: id === "UNPRICED" ? null : 123.45, rate: 7777,
    transaction_type: "Selling", row_status: "Active", is_active: true,
    effective_from: "2026-01-01", ...extra,
  });
  const db = fakeDatabase({
    v_web_products: rawRows,
    items,
    price_list_transaction_items: [
      ...rawRows.map(row => price(row.id)),
      price("AC-552", { id: "purchase-price", transaction_type: "Buying", website_price: 1, effective_from: "2026-12-01" }),
    ],
    price_lists: [{ id: "selling", code: "PL0001" }],
  }, calls);
  const catalog = load("lib/catalog.ts", {
    react: { cache: fn => fn },
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/supabase/server": { getSupabaseServerClient: () => db },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => db },
    "@/lib/storefront-data": { readStorefrontRows: async () => null },
    "next/headers": { cookies: async () => ({ get: () => undefined }) },
  });
  const h = harness([], { mocks: { "@/lib/catalog": catalog } });
  const response = await h.get("?q=pastel%20blue");
  assert.equal(response.status, 200);
  const results = (await response.json()).results;
  assert.deepEqual(results.map(row => row.productCode), ["AC-552", "UNPRICED"]);
  assert.equal(results[0].price, 123.45);
  assert.equal(results[1].price, null);
  assert.equal(results[1].hasPrice, false);
  assert.ok(calls.some(call => call.table === "items" && call.method === "eq" && call.column === "show_on_website" && call.value === true));
  assert.ok(calls.some(call => call.table === "items" && call.method === "eq" && call.column === "is_active" && call.value === true));
  assert.ok(calls.some(call => call.table === "items" && call.method === "in" && call.column === "id"));
  assert.doesNotMatch(JSON.stringify(results), /internal-|company|7777|9999|purchase-price/);
});
