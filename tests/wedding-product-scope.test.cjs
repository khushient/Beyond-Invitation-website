const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

function catalogRules() {
  return load("lib/catalog.ts", {
    "next/cache": { unstable_cache: (fn) => fn },
    "@/lib/supabase/server": {},
    "@/lib/catalog-pricing": {},
    "@/lib/storefront-data": {},
    "@/lib/reseller": {},
  });
}

function storefront(source) {
  const requests = [];
  let subjectReads = 0;
  const client = {
    from(resource) {
      assert.equal(resource, "v_storefront_products");
      const builder = {
        select(columns) { assert.equal(columns, "subject_key"); return builder; },
        order() { return builder; },
        range() { return builder; },
        async returns() {
          subjectReads += 1;
          return { data: source.map(({ subject_key }) => ({ subject_key })), error: null };
        },
      };
      return builder;
    },
    async rpc(resource, query) {
      assert.equal(resource, "storefront_product_page");
      requests.push(query);
      // Model the deployed RPC's subject scope: it precedes price facets,
      // totals and LIMIT/OFFSET. Its old wedding eligibility admits Potli bags.
      const scoped = source.filter((row) => query.p_subjects === undefined || query.p_subjects.includes(row.subject_key));
      const offset = query.p_offset ?? 0;
      const end = offset + (query.p_limit ?? 24);
      return { data: {
        products: scoped.slice(offset, end),
        total: scoped.length,
        nextOffset: end < scoped.length ? end : null,
        facets: { total: scoped.length, types: {}, prices: { "on-request": scoped.length } },
      }, error: null };
    },
  };
  const reader = load("lib/storefront-data.ts", {
    "next/cache": { unstable_cache: (fn) => fn },
    "@/lib/supabase/server": { getSupabaseServerClient: () => client },
    "@/lib/catalog-titles": { applyCatalogPrintNames: async (rows) => rows },
  });
  return { ...reader, requests, get subjectReads() { return subjectReads; } };
}

const cards = Array.from({ length: 30 }, (_, index) => ({
  id: `card-${index}`, slug: `card-${index}`, subject_key: index % 2 ? "common" : "invitation",
}));
const bags = Array.from({ length: 13 }, (_, index) => ({
  id: `bag-${index}`, slug: `bag-${index}`, subject_key: "potli bags",
}));
const mixed = [...bags.slice(0, 8), ...cards.slice(0, 15), ...bags.slice(8), ...cards.slice(15)];

test("wedding card membership excludes Potli Bags while retaining valid invitation subjects", () => {
  const { isWeddingCardProduct } = catalogRules();
  for (const subject of ["Potli Bags", " POTLI BAGS ", "potli bags"]) {
    assert.equal(isWeddingCardProduct({ subject }), false);
  }
  for (const subject of ["Common", "Invitation", "Hindu Wedding Card", "Muslim Wedding Card", "Christian Wedding Card", "Bengali"]) {
    assert.equal(isWeddingCardProduct({ subject }), true);
  }
});

test("wedding card membership requires a classification and excludes boxes by subject or category", () => {
  const { isWeddingCardProduct } = catalogRules();
  assert.equal(isWeddingCardProduct({ subject: " ", itemCategory: "\t" }), false);
  assert.equal(isWeddingCardProduct({ subject: "", itemCategory: "Wedding Cards" }), true);
  assert.equal(isWeddingCardProduct({ subject: "", itemCategory: "Wedding Box" }), false);
  assert.equal(isWeddingCardProduct({ subject: "Common", itemCategory: "  WEDDING BOXES " }), false);
  assert.equal(isWeddingCardProduct({ subject: "Wedding Box", itemCategory: "Wedding Card" }), false);
});

for (const flag of ["p_wedding_only", "p_wedding_collection"]) {
  test(`${flag} scopes out bags before RPC totals, facets and pagination`, async () => {
    const reader = storefront(mixed);
    const first = await reader.readStorefrontPage({ [flag]: true, p_limit: 24, p_include_facets: true });
    const second = await reader.readStorefrontPage({ [flag]: true, p_offset: 24, p_limit: 24, p_include_facets: true });
    assert.equal(first.products.length, 24);
    assert.equal(first.total, 30);
    assert.equal(first.facets.total, 30);
    assert.equal(first.facets.prices["on-request"], 30);
    assert.equal(first.nextOffset, 24);
    assert.equal(second.products.length, 6);
    assert.equal(second.total, 30);
    assert.equal(second.nextOffset, null);
    assert.deepEqual([...first.products, ...second.products].map((row) => row.slug), cards.map((row) => row.slug));
    assert.ok(reader.requests.every((query) => !query.p_subjects.includes("potli bags")));
  });

  test(`${flag} intersects explicit subjects without broadening an empty selection`, async () => {
    const reader = storefront(mixed);
    const narrowed = await reader.readStorefrontPage({ [flag]: true, p_subjects: ["  Common  ", " POTLI BAGS "] });
    assert.equal(narrowed.total, 15);
    assert.ok(narrowed.products.every((row) => row.subject_key === "common"));
    const empty = await reader.readStorefrontPage({ [flag]: true, p_subjects: ["potli bags"] });
    assert.deepEqual(empty.products, []);
    assert.equal(empty.total, 0);
    assert.equal(empty.facets.total, 0);
    assert.deepEqual(reader.requests.at(-1).p_subjects, []);
    assert.equal(reader.subjectReads, 0, "explicit subject scopes need no catalogue-wide subject lookup");
  });
}

test("the dedicated Potli Bags scope and unscoped catalogue retain their products", async () => {
  const reader = storefront(mixed);
  const dedicated = await reader.readStorefrontPage({ p_subjects: ["potli bags"], p_limit: 24 });
  assert.equal(dedicated.total, 13);
  assert.deepEqual(dedicated.products, bags);
  const all = await reader.readStorefrontPage({ p_limit: 100 });
  assert.equal(all.total, mixed.length);
  assert.deepEqual(all.products, mixed);
  assert.equal(reader.requests.at(-1).p_subjects, undefined);
  assert.equal(reader.subjectReads, 0);
});

test("the legacy wedding collection excludes bags and boxes even with an ordinary card category", async () => {
  const { isWeddingCardProduct } = catalogRules();
  const source = [
    { catalogId: "card", slug: "card", subject: "Common" },
    { catalogId: "bag", slug: "bag", subject: " Potli Bags " },
    { catalogId: "bag-override", slug: "bag-override", subject: "POTLI BAGS" },
    { catalogId: "box-override", slug: "box-override", subject: "Wedding Box" },
    { catalogId: "box", slug: "box", subject: "", itemCategory: "Wedding Box" },
    { catalogId: "category", slug: "category", subject: "", itemCategory: "Wedding Cards" },
    { catalogId: "unclassified", slug: "unclassified", subject: "" },
  ];
  const categories = [
    { id: "card", item_categories: { name: "Wedding Card" } },
    { id: "bag", item_categories: { name: "Potli Bags" } },
    { id: "bag-override", item_categories: { name: "Hindu Wedding Card" } },
    { id: "box-override", item_categories: { name: "Wedding Card" } },
  ];
  const builder = {
    select() { return builder; }, eq() { return builder; },
    order() { return builder; }, range() { return builder; },
    async returns() { return { data: categories, error: null }; },
  };
  const { fetchWeddingCardsWithCategoriesBase } = load("lib/catalog-item-category.ts", {
    "next/cache": { unstable_cache: (fn) => fn },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => ({ from: () => builder }) },
    "@/lib/supabase/server": {},
    "@/lib/catalog": {
      buildErpProductList: async () => source,
      isWeddingCardProduct,
      compareWeddingCardProducts: () => 0,
    },
    "@/lib/reseller": {},
    "@/lib/storefront-data": {},
  });
  const result = await fetchWeddingCardsWithCategoriesBase();
  assert.deepEqual(result.map((product) => product.slug), ["card", "category"]);
});
