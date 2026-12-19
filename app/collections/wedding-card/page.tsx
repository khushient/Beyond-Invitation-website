import type { Metadata } from "next";

import FilterableProductGrid from "@/components/FilterableProductGrid";
import ProductFaq from "@/components/ProductFaq";
import styles from "@/components/ProductListing.module.css";
import { loadCatalogPage, catalogPagePath, type CatalogSearchParams } from "@/lib/catalog-page";
import { getProductPreviewImages } from "@/lib/seo-images";
import { DEFAULT_OG_IMAGE, SITE_NAME, siteUrl } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SUBJECTS = [
  "Wedding Card",
  "Hindu Wedding Card",
  "Muslim Wedding Card",
  "Christian Wedding Card",
];

const SCOPE = { category: "wedding" as const, subjects: SUBJECTS };

const baseMetadata: Metadata = {
  description:
    "Browse all wedding card designs available at Beyond Invitation, including Hindu, Muslim, Christian and general wedding invitation cards.",
};

type PageProps = { searchParams: Promise<CatalogSearchParams> };

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { page, pageNumber } = await loadCatalogPage(await searchParams ?? {}, SCOPE);
  const title = `Wedding Cards${pageNumber > 1 ? ` – Page ${pageNumber}` : ""}`;
  const canonical = catalogPagePath("/collections/wedding-card", pageNumber);
  const productImages = getProductPreviewImages(page.products);
  const images = productImages.length ? productImages : [{ url: siteUrl(DEFAULT_OG_IMAGE), alt: SITE_NAME }];
  return {
    ...baseMetadata,
    title,
    alternates: { canonical },
    openGraph: { title, description: baseMetadata.description ?? undefined, url: siteUrl(canonical), type: "website", images },
    twitter: { card: "summary_large_image", title, description: baseMetadata.description ?? undefined, images },
  };
}

export default async function WeddingCardPage({ searchParams }: PageProps) {
  const { page, pageNumber } = await loadCatalogPage(await searchParams ?? {}, SCOPE);

  return (
    <main className="bg-white">
      <section className={styles.container}>
        <header className={styles.header}>
          <h1 className={styles.title}>Wedding Cards</h1>
          <p className={styles.intro}>
            Browse all Hindu, Muslim, Christian and general wedding card designs.
          </p>
        </header>
        {page.products.length === 0 ? (
          <div className={styles.empty}>
            <h2 className="font-serif text-2xl font-semibold text-maroon">
              No wedding cards found
            </h2>

            <p className="mt-2 text-base text-ink-mid">
              This collection is being updated. Please check back soon or contact us for help finding your invitation.
            </p>
          </div>
        ) : (
          <FilterableProductGrid initialPage={page} initialPageNumber={pageNumber} paginationPath="/collections/wedding-card" scope={SCOPE} priorityFirstImage />
        )}
      </section>
      <ProductFaq />
    </main>
  );
}
