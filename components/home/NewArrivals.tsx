import ProductCard from "@/components/ProductCard";
import { fetchNewArrivals, NEW_ARRIVALS_LIMIT } from "@/lib/catalog";
import { catalogueErrorMessage } from "@/lib/catalog-errors";

const container =
  "mx-auto max-w-[1800px] px-5 py-12 sm:px-8 sm:py-14 lg:px-[60px]";
const grid =
  "grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 lg:grid-cols-5";
const imageSizes =
  "(min-width: 1800px) 317px, (min-width: 1024px) calc(20vw - 43px), (min-width: 768px) calc(33.333vw - 37px), (min-width: 640px) calc(50vw - 44px), calc(50vw - 28px)";

export function NewArrivalsSkeleton() {
  return (
    <div className="bg-[#fcf7f0]" aria-busy="true">
      <span className="sr-only" role="status">
        Loading new arrivals
      </span>
      <div className={container} aria-hidden="true">
        <div className="mx-auto mb-8 h-11 w-56 rounded bg-stone-200" />
        <div className={`${grid} motion-safe:animate-pulse`}>
          {Array.from({ length: NEW_ARRIVALS_LIMIT }, (_, index) => (
            <div key={index}>
              <div className="aspect-square bg-white" />
              <div className="mt-3 h-5 w-4/5 rounded bg-stone-200" />
              <div className="mt-2 h-5 w-1/2 rounded bg-stone-200" />
              <div className="mt-3 h-11 rounded bg-stone-200 sm:hidden" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default async function NewArrivals() {
  const products = await fetchNewArrivals().catch((error) => {
    console.warn(
      "Homepage New Arrivals unavailable:",
      catalogueErrorMessage(error),
    );
    return [];
  });
  if (!products.length) return null;

  return (
    <section aria-labelledby="new-arrivals-heading" className="bg-[#fcf7f0]">
      <div className={container}>
        <h2
          id="new-arrivals-heading"
          className="mb-8 scroll-mt-32 text-center text-[clamp(2.25rem,3.5vw,3.75rem)] font-normal leading-[1.15] tracking-[-0.025em] text-[#70070b] [font-family:'Times_New_Roman',Times,serif]"
        >
          New Arrivals
        </h2>
        <div
          className={`${grid} [&_.product-card-image]:rounded [&_.product-card-image]:bg-white`}
        >
          {products.map((product) => (
            <ProductCard
              key={product.slug}
              product={product}
              imageSizes={imageSizes}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
