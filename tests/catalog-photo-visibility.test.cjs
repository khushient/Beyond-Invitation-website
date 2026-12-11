const assert = require("node:assert/strict");
const test = require("node:test");
const { load } = require("./channels/helper.cjs");

function row(slug, media = {}) {
  return {
    id: slug, item_code: slug, design_no: slug, slug, name: slug,
    subject: "Common", subject_key: "common", price: 20, mrp: 25,
    image_url: null, images: [], thumb_url: null, updated_at: "2026-12-01T00:00:00Z",
    ...media,
  };
}

function catalog(client, storefront = {}) {
  return load("lib/catalog.ts", {
    "react": { cache: fn => fn },
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/supabase/server": { getSupabaseServerClient: () => client },
    "@/lib/catalog-pricing": { applyCatalogDetails: async rows => rows },
    "@/lib/storefront-data": {
      readStorefrontRows: async () => null,
      readStorefrontPage: async () => null,
      ...storefront,
    },
    "@/lib/reseller": {
      applyResellerPricingToProducts: async products => products,
      applyResellerPricingToProduct: async product => product,
    },
  });
}

// Model database predicates before range/limit, including the existing
// has_photo column. Rows and RPC pages deliberately include missing photos
// unless the application supplies the corresponding query constraint.
function clientFor(source) {
  const requests = [];
  return {
    requests,
    from(resource) {
      assert.ok(["v_web_products", "v_storefront_products"].includes(resource));
      let predicates = [], start = 0, end = Infinity;
      const builder = {
        select() { return builder; },
        eq(column, value) { predicates.push(row => row[column] === value); return builder; },
        in(column, values) { predicates.push(row => values.includes(row[column])); return builder; },
        order() { return builder; },
        range(first, last) { start = first; end = last + 1; return builder; },
        limit(value) { end = value; return builder; },
        async returns() {
          return { data: source.filter(row => predicates.every(predicate => predicate(row))).slice(start, end), error: null };
        },
      };
      return builder;
    },
    async rpc(resource, query) {
      assert.equal(resource, "storefront_product_page");
      requests.push(query);
      const scoped = source.filter(row =>
        (!query.p_photos_only || row.has_photo) &&
        (query.p_subjects === undefined || query.p_subjects.includes(row.subject_key)));
      const offset = query.p_offset ?? 0;
      const end = offset + (query.p_limit ?? 24);
      return { error: null, data: {
        products: scoped.slice(offset, end), total: scoped.length,
        nextOffset: end < scoped.length ? end : null,
        facets: { total: scoped.length, types: {}, prices: { "under-25": scoped.length } },
      } };
    },
  };
}

function storefront(client) {
  return load("lib/storefront-data.ts", {
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/supabase/server": { getSupabaseServerClient: () => client },
    "@/lib/catalog-titles": { applyCatalogPrintNames: async rows => rows },
  });
}

const photographed = Array.from({ length: 23 }, (_, index) => row(`photo-${index}`, {
  image_url: `/products/photo-${index}.jpg`, has_photo: true,
}));
const mixed = photographed.flatMap((product, index) => index % 3 === 0
  ? [row(`missing-${index}`, { has_photo: false }), product]
  : [product]);

test("catalogue resolution excludes absent, blank and thumbnail-only photos while retaining primary and gallery photos", async () => {
  const { resolveCatalogProducts } = catalog({});
  const result = await resolveCatalogProducts([
    row("empty"),
    row("null", { images: null }),
    row("whitespace", { image_url: " \t\n", images: [null, "", "\u00a0\uFEFF", 42] }),
    row("thumbnail", { thumb_url: "/products/thumb.jpg" }),
    row("video", { videos: ["/products/video.mp4"] }),
    row("primary", { image_url: " /products/primary.jpg " }),
    row("gallery", { images: ["", "/products/gallery_2.jpg", " /products/gallery_1.jpg "] }),
  ]);
  assert.deepEqual(result.map(product => product.slug), ["primary", "gallery"]);
  assert.deepEqual(result[0].images, ["/products/primary.jpg"]);
  assert.deepEqual(result[1].images, ["/products/gallery_1.jpg", "/products/gallery_2.jpg"]);
});

test("legacy catalogue pagination counts and slices only photographed products without gaps or duplicates", async () => {
  const { fetchErpProductPage, fetchErpProductBySlug, fetchErpProductsBySlugs } = catalog(clientFor(mixed));
  const pages = [];
  for (let offset = 0; offset !== null;) {
    const page = await fetchErpProductPage(offset);
    pages.push(page);
    offset = page.nextOffset;
  }
  assert.deepEqual(pages.map(page => page.products.length), [10, 10, 3]);
  assert.ok(pages.every(page => page.total === 23));
  assert.deepEqual(pages.map(page => page.nextOffset), [10, 20, null]);
  assert.deepEqual(pages.flatMap(page => page.products.map(product => product.slug)), photographed.map(product => product.slug));
  assert.equal(await fetchErpProductBySlug("missing-0"), null);
  assert.equal((await fetchErpProductBySlug("photo-0")).slug, "photo-0");
  assert.deepEqual((await fetchErpProductsBySlugs(["photo-2", "missing-0", "photo-0"])).map(product => product.slug), ["photo-2", "photo-0"]);
});

test("optimized row queries filter photos before ranges and individual or curated lookups", async () => {
  const { readStorefrontRows } = storefront(clientFor(mixed));
  const first = await readStorefrontRows({ limit: 10 });
  const second = await readStorefrontRows({ offset: 10, limit: 10 });
  assert.deepEqual([...first, ...second].map(product => product.slug), photographed.slice(0, 20).map(product => product.slug));
  assert.deepEqual(await readStorefrontRows({ slug: "missing-0", limit: 1 }), []);
  assert.deepEqual((await readStorefrontRows({ slugs: ["missing-0", "photo-0"], limit: 2 })).map(product => product.slug), ["photo-0"]);
});

for (const scope of [{}, { p_wedding_collection: true, p_subjects: ["common"] }]) {
  test(`RPC photo filtering precedes totals, facets and pagination ${JSON.stringify(scope)}`, async () => {
    const client = clientFor(mixed);
    const { readStorefrontPage } = storefront(client);
    const first = await readStorefrontPage({ ...scope, p_limit: 20, p_include_facets: true });
    const last = await readStorefrontPage({ ...scope, p_offset: 20, p_limit: 20, p_include_facets: true });
    assert.equal(first.products.length, 20);
    assert.equal(first.total, 23);
    assert.equal(first.facets.total, 23);
    assert.equal(first.facets.prices["under-25"], 23);
    assert.equal(first.nextOffset, 20);
    assert.equal(last.products.length, 3);
    assert.equal(last.nextOffset, null);
    assert.deepEqual([...first.products, ...last.products].map(product => product.slug), photographed.map(product => product.slug));
    assert.ok(client.requests.every(query => query.p_photos_only === true));
  });
}

test("an older RPC signature falls back to the filtered catalogue and is not retried immediately", async () => {
  const client = clientFor(mixed);
  let rpcCalls = 0;
  client.rpc = async () => {
    rpcCalls += 1;
    return { data: null, error: { code: "PGRST202", message: "Could not find the function public.storefront_product_page with p_photos_only" } };
  };
  const readers = storefront(client);
  const { fetchErpProductPage } = catalog(client, readers);
  const first = await fetchErpProductPage();
  const second = await fetchErpProductPage(10);
  assert.equal(rpcCalls, 1);
  assert.equal(first.total, 23);
  assert.equal(first.products.length, 10);
  assert.equal(second.products.length, 10);
  assert.deepEqual([...first.products, ...second.products].map(product => product.slug), photographed.slice(0, 20).map(product => product.slug));
});
