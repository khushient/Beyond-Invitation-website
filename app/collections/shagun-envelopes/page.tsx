import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SHAGUN_ENVELOPES_ENABLED } from "@/lib/storefront-availability";

import { loadCatalogPage, type CatalogSearchParams } from "@/lib/catalog-page";
import { SHAGUN_WEB_CATEGORY, type CatalogScope } from "@/lib/catalog-browse-options";
import { getShagunEnvelopesMetadata, SHAGUN_ENVELOPES_DESCRIPTION, SHAGUN_ENVELOPES_PATH } from "@/lib/shagun-envelopes-seo";
import CollectionPageShell from "@/components/CollectionPageShell";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SCOPE: CatalogScope = { webCategory: SHAGUN_WEB_CATEGORY };
type PageProps = { searchParams: Promise<CatalogSearchParams> };

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  if (!SHAGUN_ENVELOPES_ENABLED) notFound();
  const { pageNumber } = await loadCatalogPage(await searchParams ?? {}, SCOPE);
  return getShagunEnvelopesMetadata(pageNumber);
}

export default async function ShagunEnvelopesPage({ searchParams }: PageProps) {
  if (!SHAGUN_ENVELOPES_ENABLED) notFound();

  const { page, pageNumber } = await loadCatalogPage(await searchParams ?? {}, SCOPE);

  return (
    <CollectionPageShell
      eyebrow="Premium Collection"
      title="Shagun Envelopes"
      description="Discover shagun envelopes and money envelopes for weddings, festivals and special occasions. Browse the collection and contact Beyond Invitation for design details, images and pricing, with delivery across India."
      initialPage={page}
      scope={SCOPE}
      paginationPath={SHAGUN_ENVELOPES_PATH}
      initialPageNumber={pageNumber}
      gridTitle="Explore Our Shagun Envelope Collection"
      priorityFirstImage
      structuredData={{
        name: "Shagun Envelopes",
        breadcrumbName: "Shagun Envelopes",
        listName: "Shagun envelope designs",
        description: SHAGUN_ENVELOPES_DESCRIPTION,
      }}
      emptyTitle="No Shagun Envelopes found"
      emptyDescription="This collection is being updated. Please check back soon or contact us for help finding your invitation."
      accentIcon="✉"
      breadcrumb={[
        { label: "Home", href: "/" },
        { label: "Shagun Envelopes" },
      ]}
    />
  );
}
