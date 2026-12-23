import "server-only";

import { cache } from "react";
import { unstable_cache } from "next/cache";
import DOMPurify from "isomorphic-dompurify";
import type { Product, ProductCategory } from "@/types";
import { catalogProductName } from "@/lib/product-name";
import { getProductCardImages } from "@/lib/product-card-media";
import { recentProductPhotoBatches } from "@/lib/product-photo-uploads";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { applyCatalogDetails } from "@/lib/catalog-pricing";
import { SHAGUN_WEB_CATEGORY } from "@/lib/catalog-browse-options";
import { readShagunEnvelopeRows } from "@/lib/shagun-envelope-products";
import { PRODUCTS_PER_PAGE } from "@/lib/product-page";
import {
  isPotliBagProduct,
  POTLI_BAG_MIN_ORDER_QUANTITY,
} from "@/lib/product-quantity";
import { readStorefrontPage, readStorefrontRows } from "@/lib/storefront-data";
import {
  hasStorefrontClassification,
  HIDDEN_STOREFRONT_SUBJECTS,
  isStorefrontSubjectVisible,
  isWeddingBox,
  SHAGUN_ENVELOPES_ENABLED,
} from "@/lib/storefront-availability";
import {
  selectSimilarProducts,
  type SimilarProduct,
} from "@/lib/similar-products";
import {
  applyResellerPricingToProducts,
  applyResellerPricingToProduct,
} from "@/lib/reseller";

export type CatalogProduct = Product & {
  catalogId: string;
  itemCode: string;
  itemGroup: string;
  erpName: string;
  subject: string;
  tags: string[];
  stockStatus: string;
  minOrderQty: number | null;
  orderMultiple: number | null;
  gstPct: number | null;
  hasPrice: boolean;
  updatedAt: string;
  itemCategory?: string;
  webCategory?: typeof SHAGUN_WEB_CATEGORY;
};

/** Compatibility with the existing page and checkout imports. */
export type ErpProduct = CatalogProduct;

type NullableNumber = number | string | null;

/** Public product content; Selling prices and Web Titles are applied server-side. */
export interface WebProductRow {
  id: string;
  item_code: string;
  design_no: string;
  print_name?: string | null;
  slug: string;
  name: string;
  description: string | null;
  price: NullableNumber;
  mrp: NullableNumber;
  gst_pct: NullableNumber;
  image_url: string | null;
  thumb_url: string | null;
  images: unknown;
  videos: unknown;
  subject: string | null;
  tags: string[] | null;
  badge: string | null;
  stock_status: string | null;
  min_order_qty: NullableNumber;
  order_multiple: NullableNumber;
  group_name: string | null;
  width_mm: NullableNumber;
  length_mm: NullableNumber;
  height_mm: NullableNumber;
  weight_g: NullableNumber;
  updated_at: string;
  item_category?: string;
  web_category?: typeof SHAGUN_WEB_CATEGORY;
}

function numberOrNull(value: NullableNumber): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function mediaList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values
        .filter(
          (value): value is string =>
            typeof value === "string" && value.trim() !== "",
        )
        .map((value) => value.trim()),
    ),
  );
}

function photoOrder(src: string): number {
  let filename = src.split(/[?#]/)[0].split("/").pop() ?? "";
  try {
    filename = decodeURIComponent(filename);
  } catch {
    // Keep the original filename when URL encoding is malformed.
  }
  const match = filename.match(/_(\d+)\.[^.]+$/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function normalizeCategory(subject?: string | null): ProductCategory {
  const value = (subject ?? "").toLowerCase();
  if (value.includes("luxe") || value.includes("luxury")) return "luxe";
  if (value.includes("house")) return "housewarming";
  if (value.includes("thread")) return "thread-ceremony";
  if (value.includes("naming")) return "naming-ceremony";
  if (value.includes("birthday")) return "birthday";
  if (value.includes("baby")) return "baby-shower";
  return "wedding";
}

export const NON_WEDDING_SUBJECTS = [
  "Shagun Envelopes",
  "Wedding Box",
  "Rakhi",
  "Potli Bags",
];

export function isWeddingCardProduct(
  product: Pick<CatalogProduct, "subject" | "itemCategory">,
): boolean {
  if (!hasStorefrontClassification(product) || isWeddingBox(product))
    return false;
  const subject = product.subject.trim().toLowerCase();
  return !NON_WEDDING_SUBJECTS.some((value) => value.toLowerCase() === subject);
}

export function mapCatalogRowToProduct(row: WebProductRow): CatalogProduct {
  const price = numberOrNull(row.price) ?? 0;
  const tags = mediaList(row.tags);
  // Filename positions define gallery order and the main image everywhere.
  // Unnumbered images follow numbered ones, retaining their original order.
  const images = mediaList([row.image_url, ...mediaList(row.images)]).sort(
    (a, b) => photoOrder(a) - photoOrder(b),
  );

  return {
    catalogId: row.id,
    slug: row.slug,
    name: catalogProductName({
      name: row.name,
      designNo: row.design_no,
      itemCode: row.item_code,
      subject: row.subject,
      itemCategory: row.web_category || row.item_category,
    }),
    price,
    mrp: numberOrNull(row.mrp) ?? 0,
    images,
    imageCount: images.length,
    videos: mediaList(row.videos),
    emoji: "",
    category: normalizeCategory(row.subject),
    badge: row.badge || tags[0],
    description: DOMPurify.sanitize(row.description ?? ""),
    // Legacy *_mm view aliases contain item-master lengths in centimetres.
    dimensions: {
      height: numberOrNull(row.height_mm) ?? undefined,
      width: numberOrNull(row.width_mm) ?? undefined,
      depth: numberOrNull(row.length_mm) ?? undefined,
      weight: numberOrNull(row.weight_g) ?? undefined,
    },
    // Design numbers preserve existing product URLs and order item identities.
    itemCode: row.design_no,
    printName: row.print_name?.trim() || undefined,
    itemGroup: row.group_name ?? "",
    erpName: row.design_no,
    subject: row.subject ?? "",
    tags,
    stockStatus: row.stock_status ?? "",
    minOrderQty: isPotliBagProduct({ subject: row.subject ?? "" })
      ? POTLI_BAG_MIN_ORDER_QUANTITY
      : numberOrNull(row.min_order_qty),
    orderMultiple: numberOrNull(row.order_multiple),
    gstPct: numberOrNull(row.gst_pct),
    hasPrice: price > 0,
    updatedAt: row.updated_at,
    itemCategory: row.item_category,
    webCategory: row.web_category,
  };
}

export async function resolveCatalogProducts(
  rows: WebProductRow[],
): Promise<CatalogProduct[]> {
  const resolvedRows = await applyCatalogDetails(
    rows.filter((row) => isStorefrontSubjectVisible(row.subject)),
  );
  return resolvedRows
    .map(mapCatalogRowToProduct)
    .filter(
      (product) =>
        product.images.length > 0 &&
        (hasStorefrontClassification(product) ||
          product.webCategory === SHAGUN_WEB_CATEGORY),
    );
}

// Only the server-side web membership query can qualify a web-only envelope.
// Keep this set separate from ordinary catalogue and wedding card listings.
export const fetchShagunEnvelopesBase = unstable_cache(
  async (): Promise<CatalogProduct[]> => {
    if (!SHAGUN_ENVELOPES_ENABLED) return [];
    const rows = await readShagunEnvelopeRows();
    if (!rows.length) return [];
    const products = await resolveCatalogProducts(
      rows.map((row) => ({ ...row, web_category: SHAGUN_WEB_CATEGORY })),
    );
    return products.sort(
      (a, b) =>
        (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) ||
        a.catalogId.localeCompare(b.catalogId),
    );
  },
  [
    "shagun-web-products-v1",
    SHAGUN_WEB_CATEGORY,
    HIDDEN_STOREFRONT_SUBJECTS.join("|"),
  ],
  { revalidate: 60, tags: ["catalogue"] },
);

const readCatalogProducts = unstable_cache(
  async (): Promise<CatalogProduct[]> => {
    const supabase = getSupabaseServerClient();
    const pageSize = 1000;
    const products: CatalogProduct[] = [];

    for (let offset = 0; ; offset += pageSize) {
      const optimized = await readStorefrontRows({ offset, limit: pageSize });
      if (optimized !== null) {
        products.push(...optimized.map(mapCatalogRowToProduct));
        if (optimized.length < pageSize) break;
        continue;
      }
      const { data, error } = await supabase
        .from("v_web_products")
        .select("*")
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1)
        .returns<WebProductRow[]>();

      if (error)
        throw new Error(`Product catalogue unavailable: ${error.message}`);

      const rows = data ?? [];
      products.push(...(await resolveCatalogProducts(rows)));
      if (rows.length < pageSize) break;
    }

    return products;
  },
  ["buildErpProductList-v13-classified", HIDDEN_STOREFRONT_SUBJECTS.join("|")],
  { revalidate: 60, tags: ["catalogue"] },
);

// Detail pages need only one published product, even when the full catalogue
// cache is cold. Keep Selling prices and Web Titles on the same resolution path.
const readCatalogProductBySlug = unstable_cache(
  async (slug: string): Promise<CatalogProduct | null> => {
    const optimized = await readStorefrontRows({ slug, limit: 1 });
    if (optimized !== null)
      return optimized[0] ? mapCatalogRowToProduct(optimized[0]) : null;
    const { data, error } = await getSupabaseServerClient()
      .from("v_web_products")
      .select("*")
      .eq("slug", slug)
      .limit(1)
      .returns<WebProductRow[]>();

    if (error)
      throw new Error(`Product catalogue unavailable: ${error.message}`);
    if (!Array.isArray(data)) {
      throw new Error("Product catalogue returned an invalid product list.");
    }
    if (!data.length) return null;

    return (await resolveCatalogProducts(data))[0] ?? null;
  },
  ["catalogProductBySlug-v7-classified", HIDDEN_STOREFRONT_SUBJECTS.join("|")],
  { revalidate: 60, tags: ["catalogue"] },
);

// Resolve a batch through the same public views for curated and recent products.
async function readCatalogSelection(
  field: "slug" | "id",
  values: string[],
): Promise<CatalogProduct[]> {
  if (!values.length) return [];
  const optimized = await readStorefrontRows({
    ...(field === "slug" ? { slugs: values } : { ids: values }),
    limit: values.length,
  });
  if (optimized !== null) return optimized.map(mapCatalogRowToProduct);

  const { data, error } = await getSupabaseServerClient()
    .from("v_web_products")
    .select("*")
    .in(field, values)
    .limit(values.length)
    .returns<WebProductRow[]>();
  if (error) throw new Error(`Product catalogue unavailable: ${error.message}`);
  return resolveCatalogProducts(data ?? []);
}

const readCatalogProductsBySlugs = unstable_cache(
  async (slugs: string[]) => readCatalogSelection("slug", slugs),
  [
    "catalogProductsBySlugs-v4-classified",
    HIDDEN_STOREFRONT_SUBJECTS.join("|"),
  ],
  { revalidate: 60, tags: ["catalogue"] },
);

export const NEW_ARRIVALS_LIMIT = 10;

// An item can be created months before its photos are uploaded. A price edit
// or a new reference to an old photo must not promote it to New Arrivals.
const readNewArrivals = unstable_cache(
  async (): Promise<CatalogProduct[]> => {
    const arrivals = new Map<string, CatalogProduct>();
    let envelopes: CatalogProduct[] | undefined;

    for await (const uploads of recentProductPhotoBatches()) {
      const owners = { slug: new Set<string>(), id: new Set<string>() };
      for (const upload of uploads) owners[upload.field].add(upload.owner);
      const [gallery, dashboard] = await Promise.all([
        readCatalogSelection("slug", [...owners.slug]),
        readCatalogSelection("id", [...owners.id]),
      ]);
      const bySlug = new Map(gallery.map((p) => [p.slug, p]));
      const byId = new Map(dashboard.map((p) => [p.catalogId, p]));
      if (bySlug.size < owners.slug.size || byId.size < owners.id.size) {
        envelopes ??= await fetchShagunEnvelopesBase();
        for (const product of envelopes) {
          if (!bySlug.has(product.slug)) bySlug.set(product.slug, product);
          if (!byId.has(product.catalogId))
            byId.set(product.catalogId, product);
        }
      }

      for (const { field, owner, url } of uploads) {
        const product = (field === "slug" ? bySlug : byId).get(owner);
        if (!product?.slug || arrivals.has(product.slug)) continue;
        // Unlinked and deleted uploads can still exist in storage. Keep the
        // catalogue cover even if a later gallery photo determined the order.
        const photos = getProductCardImages(product.images);
        if (!photos.some((photo) => photo.split(/[?#]/)[0] === url)) continue;
        arrivals.set(product.slug, {
          ...product,
          images: [photos[0]],
          videos: [],
        });
        if (arrivals.size === NEW_ARRIVALS_LIMIT) return [...arrivals.values()];
      }
    }
    return [...arrivals.values()];
  },
  [
    "new-arrivals-photo-uploads-v2",
    String(NEW_ARRIVALS_LIMIT),
    HIDDEN_STOREFRONT_SUBJECTS.join("|"),
  ],
  { revalidate: 60, tags: ["catalogue"] },
);

export async function fetchNewArrivals(): Promise<CatalogProduct[]> {
  return applyResellerPricingToProducts(await readNewArrivals());
}

// The optimized reader filters before pagination. The legacy path resolves
// prices, photos and paused subjects before slicing.
const readCatalogProductPage = unstable_cache(
  async (
    offset: number,
    pricedOnly = false,
  ): Promise<{
    products: CatalogProduct[];
    nextOffset: number | null;
    total: number;
  }> => {
    const optimized = await readStorefrontPage({
      p_offset: offset,
      p_limit: PRODUCTS_PER_PAGE,
      ...(pricedOnly ? { p_priced_only: true } : {}),
    });
    if (optimized !== null)
      return {
        products: optimized.products.map(mapCatalogRowToProduct),
        nextOffset: optimized.nextOffset,
        total: optimized.total,
      };
    const products = (await readCatalogProducts()).filter(
      (product) =>
        !pricedOnly || (Number.isFinite(product.price) && product.price > 0),
    );
    const end = offset + PRODUCTS_PER_PAGE;
    return {
      products: products.slice(offset, end),
      nextOffset: end < products.length ? end : null,
      total: products.length,
    };
  },
  [
    "catalogProductPage-v8-classified",
    String(PRODUCTS_PER_PAGE),
    HIDDEN_STOREFRONT_SUBJECTS.join("|"),
  ],
  { revalidate: 60, tags: ["catalogue"] },
);

// Deduplicate concurrent metadata/page reads as well as caching across requests.
// Only base prices belong in this cache; visitor-specific pricing stays outside.
export const buildErpProductList = cache(
  async function buildErpProductList(): Promise<CatalogProduct[]> {
    return readCatalogProducts();
  },
);

async function addWebEnvelopes(bySlug: Map<string, CatalogProduct>) {
  for (const product of await fetchShagunEnvelopesBase()) {
    if (!bySlug.has(product.slug)) bySlug.set(product.slug, product);
  }
}

export async function fetchErpProductsBase(): Promise<CatalogProduct[]> {
  return buildErpProductList();
}

export async function fetchErpProducts(): Promise<CatalogProduct[]> {
  const products = await buildErpProductList();
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  await addWebEnvelopes(bySlug);
  return applyResellerPricingToProducts([...bySlug.values()]);
}

/** Cache only this page's base products, then price it for the current visitor. */
export async function fetchErpProductPage(
  offset = 0,
  pricedOnly = false,
): Promise<{
  products: CatalogProduct[];
  nextOffset: number | null;
  total: number;
}> {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 2147483647 - PRODUCTS_PER_PAGE
  ) {
    throw new Error("Provide a valid product offset.");
  }
  const page = await readCatalogProductPage(offset, pricedOnly);
  return {
    products: await applyResellerPricingToProducts(page.products),
    nextOffset: page.nextOffset,
    total: page.total,
  };
}

export async function fetchWeddingCardProductsBase(): Promise<
  CatalogProduct[]
> {
  return (await buildErpProductList())
    .filter(isWeddingCardProduct)
    .sort(compareWeddingCardProducts);
}

export function compareWeddingCardProducts(
  a: CatalogProduct,
  b: CatalogProduct,
) {
  const photoDifference =
    Number(b.images.some((image) => image.trim())) -
    Number(a.images.some((image) => image.trim()));
  const priceDifference = Number(b.hasPrice) - Number(a.hasPrice);
  const newestDifference =
    (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
  return (
    photoDifference ||
    priceDifference ||
    newestDifference ||
    a.slug.localeCompare(b.slug, "en")
  );
}

async function readLinkedProduct(slug: string): Promise<CatalogProduct | null> {
  const product = await readCatalogProductBySlug(slug);
  if (product) return product;
  return (
    (await fetchShagunEnvelopesBase()).find((item) => item.slug === slug) ??
    null
  );
}

// Metadata and the page share one lookup and one visitor-pricing operation per
// render. Only the base product enters the persistent cache above.
export const fetchErpProductBySlug = cache(
  async (slug: string): Promise<CatalogProduct | null> =>
    applyResellerPricingToProduct(await readLinkedProduct(slug)),
);

/** Preserve curated order, skipping duplicate and unpublished product slugs. */
export async function fetchErpProductsBySlugs(
  slugs: string[],
): Promise<CatalogProduct[]> {
  const requested = [
    ...new Set(slugs.map((slug) => slug.trim()).filter(Boolean)),
  ];
  if (!requested.length) return [];
  const products = await readCatalogProductsBySlugs(requested);
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  if (bySlug.size < requested.length) await addWebEnvelopes(bySlug);
  const ordered = requested.flatMap((slug) => {
    const product = bySlug.get(slug);
    return product ? [product] : [];
  });
  return applyResellerPricingToProducts(ordered);
}

/** Read one published gallery on demand without any visitor-pricing lookup. */
export async function fetchErpProductImages(
  slug: string,
): Promise<string[] | null> {
  return (await readLinkedProduct(slug))?.images ?? null;
}

/** Rank the full published catalogue using the prices this visitor sees. */
export async function fetchRelatedErpProducts(
  product: SimilarProduct,
  limit = 4,
): Promise<CatalogProduct[]> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
  // Cache only base catalogue data. Reprice before comparing distances because
  // visitor margins and rounding can change which prices are equally close.
  const products = await applyResellerPricingToProducts(
    await buildErpProductList(),
  );
  return selectSimilarProducts(product, products, limit);
}

export const getCatalogProducts = fetchErpProducts;
