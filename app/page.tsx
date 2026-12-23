// app/page.tsx

import type { Metadata } from "next";
import { Suspense } from "react";

import { getAllCategories } from "@/lib/products";

import JsonLd from "@/components/seo/JsonLd";
import { getHomepageStructuredData } from "@/lib/business-schema";
import { getHomepageMetadata, HOMEPAGE_DESCRIPTION } from "@/lib/homepage-seo";

import { CelebrationGrid, WhyUs, OurShowroom } from "@/components/Sections";

import HeroVideo from "@/components/HeroVideo";
import HomeProducts, {
  HomeProductsSkeleton,
} from "@/components/home/HomeProducts";
import Catalogue, { CatalogueSkeleton } from "@/components/home/Catalogue";
import KindWords from "@/components/KindWords";
import HomeTextAnimation from "@/components/HomeTextAnimation";
import WeddingBoxesEditorial from "@/components/WeddingBoxesEditorial";
import CustomerReviewVideo from "@/components/CustomerReviwVideo";
import PotliBags, { PotliBagsSkeleton } from "@/components/home/PotliBags";
import NewArrivals, {
  NewArrivalsSkeleton,
} from "@/components/home/NewArrivals";
import LatestStories, {
  LatestStoriesSkeleton,
} from "@/components/home/LatestStories";

export const dynamic = "force-dynamic";

export const revalidate = 0;

export const metadata: Metadata = getHomepageMetadata();

export default async function HomePage() {
  const categories = await getAllCategories();

  return (
    <>
      <JsonLd data={getHomepageStructuredData(HOMEPAGE_DESCRIPTION)} />

      <div data-home-text-motion className="overflow-hidden">
        <HeroVideo />

        <WeddingBoxesEditorial />

        <HomeTextAnimation />

        <CelebrationGrid categories={categories} />

        <div data-no-text-motion>
          <Suspense fallback={<PotliBagsSkeleton />}>
            <PotliBags />
          </Suspense>
        </div>

        <div data-no-text-motion>
          <Suspense fallback={<NewArrivalsSkeleton />}>
            <NewArrivals />
          </Suspense>
        </div>

        {/* Stream the catalogue independently of the hero and editorial content.
            Keep streamed headings out of the one-time page animation scan. */}
        <div data-no-text-motion>
          <Suspense fallback={<HomeProductsSkeleton />}>
            <HomeProducts description={HOMEPAGE_DESCRIPTION} />
          </Suspense>
        </div>

        <WhyUs />

        <OurShowroom />

        <div data-no-text-motion>
          <Suspense fallback={<CatalogueSkeleton />}>
            <Catalogue />
          </Suspense>
        </div>

        <div data-no-text-motion>
          <Suspense fallback={<LatestStoriesSkeleton />}>
            <LatestStories />
          </Suspense>
        </div>

        <KindWords />

        <CustomerReviewVideo />
      </div>
    </>
  );
}
