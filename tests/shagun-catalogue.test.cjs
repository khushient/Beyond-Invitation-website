const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

const scope = { webCategory: "Shagun Envelopes" };

function webCatalogue(subjects) {
  const item = (id, web_category_ids, overrides = {}) => ({
    id, slug: id, design_no: id, name: id, item_code: id,
    web_category_ids, is_active: true, show_on_website: true,
    subject: null, item_category: "", images: ["/envelope.jpg"], ...overrides,
  });
  const items = [
    item("g206-21", ["other", "shagun"]),
    item("g206-32", ["shagun", "second-id"]),
    item("g206-33", []),
    item("ordinary", [], { item_category: "Envelopes" }),
    item("ordinary-exact", [], { item_category: "Shagun Envelopes" }),
    item("subject-only", [], { subject: "Shagun Envelopes" }),
    item("wrong", ["other"]),
    item("unpublished", ["shagun"], { show_on_website: false }),
    item("inactive", ["shagun"], { is_active: false }),
    item("photo-missing", ["shagun"], { images: [" "] }),
  ];
  const publicReads = [];
  const client = {
    from(table) {
      assert.ok(["subjects", "items", "v_web_products"].includes(table));
      let rows = table === "subjects" ? subjects : items;
      const query = {
        select() { return query; },
        eq(key, value) { rows = rows.filter(row => row[key] === value); return query; },
        contains(key, value) {
          assert.equal(key, "web_category_ids");
          const [id] = JSON.parse(value);
          rows = rows.filter(row => row[key].includes(id));
          return query;
        },
        in(key, values) {
          assert.equal(table, "v_web_products");
          publicReads.push(...values);
          rows = rows.filter(row => values.includes(row[key]));
          return query;
        },
        order() { return query; },
        range(start, end) { rows = rows.slice(start, end + 1); return query; },
        async returns() { return { data: rows, error: null }; },
      };
      return query;
    },
  };
  const catalog = load("lib/catalog.ts", {
    "react": { cache: fn => fn },
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => client },
    "@/lib/supabase/server": { getSupabaseServerClient: () => client },
    "@/lib/catalog-pricing": { applyCatalogDetails: async rows => rows },
    "@/lib/storefront-data": { readStorefrontRows: async () => [] },
    "@/lib/reseller": {
      applyResellerPricingToProduct: async product => product,
      applyResellerPricingToProducts: async products => products,
    },
  });
  return { catalog, publicReads };
}

test("only exact Shagun web membership admits published, active designs with photos", async () => {
  const { catalog, publicReads } = webCatalogue([
    { id: "shagun", name: "Shagun Envelopes" },
    { id: "second-id", name: "Shagun Envelopes" },
    { id: "other", name: "Sagun Envelopes" },
  ]);
  const matches = await catalog.fetchShagunEnvelopesBase();
  assert.deepEqual(publicReads, ["g206-21", "g206-32", "photo-missing"]);
  assert.deepEqual(matches.map(item => item.slug), ["g206-21", "g206-32"]);
  assert.equal(matches[0].itemCategory, "");
  assert.equal(matches[0].webCategory, scope.webCategory);
  assert.equal((await catalog.fetchErpProductBySlug("g206-21")).slug, "g206-21");
  assert.deepEqual(await catalog.fetchErpProductImages("g206-32"), ["/envelope.jpg"]);
  assert.equal(await catalog.fetchErpProductBySlug("g206-33"), null);
  assert.deepEqual(await catalog.fetchWeddingCardProductsBase(), []);
  assert.deepEqual(await catalog.getCatalogProducts(), matches);
  assert.deepEqual(await catalog.fetchErpProductsBySlugs(["g206-21", "g206-33"]), [matches[0]]);
});

test("missing web category never falls back to ordinary categories or subjects", async () => {
  const { catalog, publicReads } = webCatalogue([{ id: "other", name: "Sagun Envelopes" }]);
  assert.deepEqual(await catalog.fetchShagunEnvelopesBase(), []);
  assert.deepEqual(publicReads, []);
});

test("ordinary carts skip the envelope lookup and web-only envelopes retain server price checks", async () => {
  let reads = 0;
  const card = { name: "Card", itemCode: "CARD", slug: "card", price: 20, hasPrice: true };
  const envelope = { name: "Shagun envelope", itemCode: "ENV", slug: "env", price: 0, hasPrice: false };
  const { resolveCartProducts } = load("lib/checkout.ts", {
    "@/lib/catalog": {
      buildErpProductList: async () => [card],
      fetchShagunEnvelopesBase: async () => { reads++; return [envelope]; },
    },
    "@/lib/reseller": {},
  });
  await resolveCartProducts([{ slug: "card", quantity: 50 }]);
  assert.equal(reads, 0);
  await assert.rejects(resolveCartProducts([{ slug: "env", quantity: 50 }]), /price on request/);
  envelope.price = 12;
  envelope.hasPrice = true;
  const cart = await resolveCartProducts([{ itemCode: "ENV", slug: "env", quantity: 50 }]);
  assert.equal(cart.amountPaise, 60000);
});

const products = Array.from({ length: 55 }, (_, index) => {
  const code = `E${String(index + 1).padStart(3, "0")}`;
  return {
    catalogId: code, slug: code.toLowerCase(), name: code, itemCode: code,
    printName: code, subject: "", itemCategory: "", webCategory: scope.webCategory,
    images: [`/products/${code}-1.jpg`, `/products/${code}-2.jpg`], videos: [],
    description: index === 0 ? "<p>A floral money envelope.</p><p>Printing details.</p>" : "",
    price: (index + 1) * 10, mrp: (index + 1) * 20, updatedAt: "2026-11-01T00:00:00Z",
  };
});

function catalogue(available = true, sourceProducts = products) {
  const reads = [];
  const catalogModule = load("lib/catalog-browse.ts", {
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/storefront-availability": {
      HIDDEN_STOREFRONT_SUBJECTS: available ? [] : ["shagun envelopes"],
      SHAGUN_ENVELOPES_ENABLED: available,
    },
    "@/lib/catalog": {
      fetchErpProductsBase: async () => assert.fail("Do not fetch unrelated catalogue products"),
      fetchShagunEnvelopesBase: async () => {
        reads.push("web");
        return sourceProducts;
      },
    },
    "@/lib/catalog-item-category": {
      fetchProductsByItemCategoryBase: async () => assert.fail("Ordinary categories do not determine membership"),
    },
    "@/lib/storefront-data": {
      readStorefrontPage: async () => assert.fail("The page RPC cannot scope web_category_ids"),
    },
    "@/lib/reseller": {
      getActiveResellerFromCookies: async () => null,
      applyMarginToPrice: price => price,
    },
  });
  return { ...catalogModule, reads };
}

test("the web category includes envelopes with no ordinary classification and paginates the set", async () => {
  const { fetchCatalogProductPage, reads } = catalogue();
  const first = await fetchCatalogProductPage(scope);
  assert.deepEqual(reads, ["web"]);
  assert.equal(first.total, 55);
  assert.equal(first.products.length, 24);
  assert.equal(first.nextOffset, 24);
  const second = await fetchCatalogProductPage({ ...scope, offset: 24 });
  assert.equal(second.total, 55);
  assert.equal(second.products.length, 24);
  assert.equal(second.products[0].slug, "e025");
  assert.equal(second.products[6].webCategory, "Shagun Envelopes");
  assert.equal(second.nextOffset, 48);
  const last = await fetchCatalogProductPage({ ...scope, offset: 48 });
  assert.equal(last.products.length, 7);
  assert.equal(last.nextOffset, null);
  assert.equal(new Set([...first.products, ...second.products, ...last.products].map(product => product.slug)).size, 55);
});

test("price filters and sorting apply before pagination, while compact image alternatives retain existing details", async () => {
  const { fetchCatalogProductPage } = catalogue();
  const filtered = await fetchCatalogProductPage({ ...scope, price: "100-300", sort: "price-desc" });
  assert.equal(filtered.total, 20);
  assert.equal(filtered.products.length, 20);
  assert.equal(filtered.products[0].price, 290);
  assert.equal(filtered.products.at(-1).price, 100);
  assert.equal(filtered.nextOffset, null);
  const sortedSecond = await fetchCatalogProductPage({ ...scope, sort: "price-desc", offset: 24 });
  assert.equal(sortedSecond.products[0].price, 310);
  const first = await fetchCatalogProductPage(scope);
  assert.equal(first.products[0].imageAlt, "A floral money envelope. (E001)");
  assert.equal(first.products[0].description, "");
  assert.equal(first.products[0].images.length, 1);
  assert.equal(first.products[0].imageCount, 2);
  assert.equal(first.products[1].imageAlt, "Shagun envelope (E002)");
  assert.equal(sortedSecond.products[0].imageAlt, "Shagun envelope (E031)");
});

test("unsupported web categories fail instead of returning the full catalogue", async () => {
  const { fetchCatalogProductPage, reads } = catalogue();
  for (const webCategory of ["", "Envelopes", "Sagun Envelopes", "Wedding Cards"]) {
    await assert.rejects(fetchCatalogProductPage({ webCategory }), /valid web category/);
  }
  assert.deepEqual(reads, []);
});

test("unpriced envelopes remain discoverable but do not match numeric bands or outrank priced designs", async () => {
  const mixed = [0, 20, 120, 500, 1200, 0].map((price, index) => ({
    ...products[index], price, hasPrice: price > 0,
  }));
  const { fetchCatalogProductPage } = catalogue(true, mixed);
  const all = await fetchCatalogProductPage(scope);
  assert.equal(all.total, 6);
  for (const [price, expected] of [
    ["under-100", [20]], ["100-300", [120]],
    ["300-1000", [500]], ["above-1000", [1200]],
  ]) {
    const result = await fetchCatalogProductPage({ ...scope, price });
    assert.deepEqual(result.products.map(product => product.price), expected);
  }
  const ascending = await fetchCatalogProductPage({ ...scope, sort: "price-asc" });
  const descending = await fetchCatalogProductPage({ ...scope, sort: "price-desc" });
  assert.deepEqual(ascending.products.map(product => product.price), [20, 120, 500, 1200, 0, 0]);
  assert.deepEqual(descending.products.map(product => product.price), [1200, 500, 120, 20, 0, 0]);
  assert.deepEqual(ascending.products.slice(-2).map(product => product.slug), ["e001", "e006"]);
});

test("the existing envelope availability flag also applies to items without a Subject", async () => {
  const { fetchCatalogProductPage, reads } = catalogue(false);
  assert.deepEqual(await fetchCatalogProductPage(scope), { products: [], total: 0, nextOffset: null });
  assert.deepEqual(reads, []);
});

test("client scope serialization and browse API preserve envelope membership for filters and later pages", async () => {
  const { catalogBrowseQuery } = load("lib/catalog-browse-options.ts");
  const query = new URLSearchParams(catalogBrowseQuery(scope, "under-100", "price-desc"));
  query.set("offset", "24");
  const calls = [];
  const { GET } = load("app/api/catalog/browse/route.ts", {
    "@/lib/catalog-browse": { fetchCatalogProductPage: async options => {
      calls.push(options);
      return { products: [], total: 0, nextOffset: null };
    } },
  });
  const result = await GET(new Request(`https://example.test/api/catalog/browse?${query}`));
  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].webCategory, scope.webCategory);
  assert.equal(calls[0].offset, 24);
  assert.equal(calls[0].price, "under-100");
  assert.equal(calls[0].sort, "price-desc");
  for (const invalid of ["webCategory=", "webCategory=Sagun+Envelopes", "webCategory=Envelopes",
    "webCategory=Shagun+Envelopes&webCategory=Envelopes", "itemCategories=Envelopes,Sagun+Envelopes"]) {
    const response = await GET(new Request("https://example.test/api/catalog/browse?" + invalid));
    assert.equal(response.status, 400);
  }
  assert.equal(calls.length, 1);
});

test("server collection pagination shares the same item scope when clamping an obsolete page URL", async () => {
  const calls = [];
  const { loadCatalogPage } = load("lib/catalog-page.ts", {
    "react": { cache: fn => fn },
    "@/lib/catalog-browse": { fetchCatalogProductPage: async options => {
      calls.push(options);
      return { products: [], total: 55, nextOffset: null };
    } },
  });
  const result = await loadCatalogPage({ page: "999" }, scope);
  assert.equal(result.pageNumber, 3);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].offset, 48);
  assert.equal(calls[0].webCategory, scope.webCategory);
  assert.equal(calls[1].webCategory, scope.webCategory);
});
