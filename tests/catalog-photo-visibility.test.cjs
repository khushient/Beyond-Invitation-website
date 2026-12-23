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

function catalog(client, storefront = {}, admin, envelopes = []) {
  return load("lib/catalog.ts", {
    "react": { cache: fn => fn },
    "next/cache": { unstable_cache: fn => fn },
    "@/lib/supabase/server": { getSupabaseServerClient: () => client },
    "@/lib/supabase/admin": { getSupabaseAdminClient: () => admin },
    "@/lib/shagun-envelope-products": { readShagunEnvelopeRows: async () => envelopes },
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

// Model the database predicates before range/limit. Missing media and missing
// classifications must both be excluded by the query.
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
        or(expression) {
          const prefix = 'subject_key.neq."",item_category.match.';
          assert.ok(expression.startsWith(prefix));
          const nonblank = new RegExp(expression.slice(prefix.length));
          predicates.push(row => row.subject_key || nonblank.test(row.item_category ?? ""));
          return builder;
        },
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
        (!query.p_classified_only || row.subject_key || row.item_category?.trim()) &&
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
  ...(index === 0 ? { subject: null, subject_key: "", item_category: "Wedding Cards" } : {}),
}));
const mixed = photographed.flatMap((product, index) => index % 3 === 0
  ? [
    row(`missing-${index}`, { has_photo: false }),
    row(`unclassified-${index}`, {
      subject: null, subject_key: "", item_category: index ? "\t \u00a0\ufeff" : null,
      image_url: "/products/gallery.jpg", has_photo: true, item_group: "Wedding Cards",
    }),
    product,
  ]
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

test("legacy catalogue pagination requires a photo and either classification without gaps or duplicates", async () => {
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
  assert.equal(await fetchErpProductBySlug("unclassified-0"), null);
  assert.equal((await fetchErpProductBySlug("photo-0")).slug, "photo-0");
  assert.deepEqual((await fetchErpProductsBySlugs(["photo-2", "missing-0", "unclassified-0", "photo-0"])).map(product => product.slug), ["photo-2", "photo-0"]);
});

test("optimized row queries filter photos and classification before ranges and individual or curated lookups", async () => {
  const { readStorefrontRows } = storefront(clientFor(mixed));
  const first = await readStorefrontRows({ limit: 10 });
  const second = await readStorefrontRows({ offset: 10, limit: 10 });
  assert.deepEqual([...first, ...second].map(product => product.slug), photographed.slice(0, 20).map(product => product.slug));
  assert.deepEqual(await readStorefrontRows({ slug: "missing-0", limit: 1 }), []);
  assert.deepEqual(await readStorefrontRows({ slug: "unclassified-0", limit: 1 }), []);
  assert.deepEqual((await readStorefrontRows({ slugs: ["missing-0", "unclassified-0", "photo-0"], limit: 2 })).map(product => product.slug), ["photo-0"]);
});

const uploadUrl = key => `https://example.test/storage/v1/object/public/item_images/${key}`;
function uploadStorage(...pages) {
  const bucket = {
    getPublicUrl(key) { return { data: { publicUrl: uploadUrl(key) } }; },
    async listV2({ sortBy, cursor, with_delimiter }) {
      assert.deepEqual(sortBy, { column: "created_at", order: "desc" });
      assert.equal(with_delimiter, false);
      const index = Number(cursor ?? 0);
      const objects = pages[index].map(name => ({ name }));
      return { data: { objects, hasNext: index + 1 < pages.length, nextCursor: String(index + 1) } };
    },
  };
  return { storage: { from(name) { assert.equal(name, "item_images"); return bucket; } } };
}

for (const optimized of [true, false]) {
  test(`new arrivals follow actual upload order across pages and stop at ten products (optimized: ${optimized})`, async () => {
    const dashboardId = "00000000-0000-4000-8000-000000000001";
    const dashboardPhoto = `dashboard/company/${dashboardId}/new.webp`;
    const envelopePhoto = "gallery/G206_17/cover.png";
    const otherPhotos = photographed.map(p => `gallery/${p.slug}/cover.jpg`);
    const envelope = row("g206-17", {
      subject: null, item_category: "", image_url: uploadUrl(envelopePhoto),
    });
    const rows = [
      ...photographed.map((p, i) => ({ ...p, image_url: uploadUrl(otherPhotos[i]) })).reverse(),
      row("copy", { image_url: uploadUrl(otherPhotos[0]), has_photo: true, created_at: "2026-12-22" }),
      row("edit", { image_url: "/old.jpg", has_photo: true, updated_at: "2026-12-23" }),
      row("unclassified", { subject: "", subject_key: "", image_url: uploadUrl("gallery/unclassified/a.jpg"), has_photo: true }),
      row("644", { id: dashboardId, price: null, images: ["/cover.jpg", uploadUrl(dashboardPhoto)], has_photo: true }),
    ];
    const storage = uploadStorage(
      ["gallery/unpublished/a.jpg", "gallery/unclassified/a.jpg", "gallery/edit/deleted.jpg",
        "gallery/copy/removed.jpg", envelopePhoto, dashboardPhoto, otherPhotos[0]],
      [otherPhotos[0], ...otherPhotos.slice(1)],
    );
    const client = clientFor(rows);
    const { fetchNewArrivals } = catalog(client, optimized ? storefront(client) : {}, storage, [envelope]);
    const products = await fetchNewArrivals();
    assert.deepEqual(products.map(p => p.slug), [
      "g206-17", "644", ...photographed.slice(0, 8).map(p => p.slug),
    ]);
    assert.deepEqual(products[1].images, ["/cover.jpg"]);
    assert.equal(products[1].price, 0);
  });
}

test("new arrivals ignore thumbnails, videos and files no longer in the gallery", async () => {
  const files = ["thumb/thumb/a.jpg", "gallery/video/a.mp4", "gallery/deleted/a.jpg", "gallery/card/main.jpg"];
  const client = clientFor(["thumb", "video", "deleted", "card"].map((slug, i) =>
    row(slug, { images: [i === 2 ? "/old.jpg" : uploadUrl(files[i])], has_photo: true })));
  const { fetchNewArrivals } = catalog(client, storefront(client), uploadStorage(files));
  assert.deepEqual((await fetchNewArrivals()).map(p => p.slug), ["card"]);
});

for (const scope of [{}, { p_wedding_collection: true, p_subjects: ["common", ""] }]) {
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
    assert.ok(client.requests.every(query => query.p_photos_only && query.p_classified_only));
  });
}

test("an older RPC signature falls back to the filtered catalogue and is not retried immediately", async () => {
  const client = clientFor(mixed);
  let rpcCalls = 0;
  client.rpc = async () => {
    rpcCalls += 1;
    return { data: null, error: { code: "PGRST202", message: "Could not find the function public.storefront_product_page with p_classified_only" } };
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

test("storefront SQL applies visibility and card membership before pagination and price counts", {
  skip: process.env.STOREFRONT_PGLITE_PATH ? false : "Set STOREFRONT_PGLITE_PATH for isolated Postgres verification",
}, async t => {
  const { PGlite } = require(process.env.STOREFRONT_PGLITE_PATH);
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE TABLE public.v_storefront_products (
      id serial PRIMARY KEY, slug text, subject_key text, item_category text, has_photo boolean,
      normalized_category text DEFAULT 'wedding', wedding_eligible boolean DEFAULT true,
      price numeric DEFAULT 20, mrp numeric DEFAULT 30, has_price boolean DEFAULT true, updated_at timestamptz
    );
    GRANT SELECT ON public.v_storefront_products TO anon, authenticated;
    INSERT INTO public.v_storefront_products (slug, subject_key, item_category, has_photo) VALUES
      ('unclassified', '', '', true),
      ('blank', '', E' \\t\u00a0\ufeff', true),
      ('missing-photo', 'common', 'Wedding Card', false),
      ('box', '', 'Wedding Box', true),
      ('subject', 'common', '', true),
      ('box-with-subject', 'common', '  WEDDING BOXES ', true),
      ('bag', 'potli bags', 'Wedding Card', true),
      ('category', '', 'Wedding Cards', true),
      ('both', 'common', 'Wedding Card', true);
  `);
  for (const name of ["20261211_storefront_photos_only", "20261219_storefront_classification"]) {
    await db.exec(require("node:fs").readFileSync(
      require("node:path").join(__dirname, "..", "supabase", "migrations", name + ".sql"), "utf8"));
  }
  await db.exec("SET ROLE anon");
  const page = async scope => (await db.query(`
    SELECT public.storefront_product_page(p_photos_only => true, p_classified_only => true,
      p_include_facets => true, ${scope}) AS result
  `)).rows[0].result;
  const slugs = result => result.products.map(product => product.slug);
  assert.deepEqual(slugs(await page("p_limit => 10")), ["box", "subject", "box-with-subject", "bag", "category", "both"]);
  assert.deepEqual(slugs(await page("p_item_category => 'Wedding Box'")), ["box"]);
  for (const flag of ["p_wedding_only", "p_wedding_collection"]) {
    const first = await page(flag + " => true, p_limit => 2");
    assert.deepEqual(slugs(first), ["subject", "category"]);
    assert.equal(first.total, 3);
    assert.equal(first.facets.total, 3);
    assert.equal(first.facets.prices["under-25"], 3);
    assert.equal(first.nextOffset, 2);
    const last = await page(flag + " => true, p_limit => 2, p_offset => 2");
    assert.deepEqual(slugs(last), ["both"]);
    assert.equal(last.nextOffset, null);
  }
});
