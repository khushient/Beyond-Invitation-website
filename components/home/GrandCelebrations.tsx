"use client";

import { useState } from "react";
import Link from "@/components/NavigationLink";
import CloudinaryImage from "@/components/CloudinaryImage";
import ProductImage from "@/components/ProductImage";

export type CelebrationImage = { src: string; alt: string; slug: string };

export default function GrandCelebrations({
  invitation,
  box,
}: {
  invitation: CelebrationImage | null;
  box: CelebrationImage | null;
}) {
  const [failedImages, setFailedImages] = useState<string[]>([]);

  const collections = [
    {
      title: "Premium Invitations",
      href: "/wedding-cards?price=above-100&sort=price-desc",
      src: "https://res.cloudinary.com/ezm1daef/image/upload/v1797857930/Ivory_invitation_with_Indian_bridal_florals.png",
      alt: "Ivory wedding invitation with Indian bridal florals",
      product: invitation,
    },
    {
      title: "Luxury Invitation Box",
      href: "/wedding-boxes",
      src: "https://res.cloudinary.com/ezm1daef/image/upload/v1797857965/Open_Ivory_Wedding_Invitation_Box.png",
      alt: "Open ivory wedding invitation box",
      product: box,
    },
  ];

  const imageProps = {
    fill: true,
    sizes:
      "(min-width: 1800px) 830px, (min-width: 1024px) calc(50vw - 70px), (min-width: 640px) calc(50vw - 42px), calc(100vw - 40px)",
    quality: 90,
    loading: "lazy",
    className:
      "object-contain mix-blend-multiply motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.025]",
  } as const;

  function markFailed(src: string) {
    setFailedImages((failed) => [...failed, src]);
  }

  return (
    <section
      aria-labelledby="grand-celebrations-heading"
      className="bg-white pb-14 pt-3 sm:pb-16"
    >
      <div className="mx-auto max-w-[1800px] px-5 sm:px-8 lg:px-[60px]">
        <h2
          id="grand-celebrations-heading"
          className="mb-8 text-[1.875rem] font-semibold leading-tight tracking-[0.035em] text-[#171717] sm:mb-12 sm:text-[2.125rem]"
        >
          Curated for Grand Celebrations
        </h2>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {collections.map(({ title, href, src, alt, product }) => (
            <Link
              key={title}
              href={href}
              aria-label={`Explore ${title}`}
              data-featured-product={product?.slug}
              className="group relative isolate block aspect-[9/8] min-w-0 overflow-hidden bg-[#f5e5d0] text-[#830707] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#830707]"
            >
              {src && !failedImages.includes(src) ? (
                <CloudinaryImage
                  {...imageProps}
                  src={src}
                  alt={alt}
                  onError={() => markFailed(src)}
                />
              ) : product?.src && !failedImages.includes(product.src) ? (
                <ProductImage
                  {...imageProps}
                  src={product.src}
                  alt={product.alt}
                  storageTransform
                  onError={() => markFailed(product.src)}
                />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center px-8 pb-16 text-center text-lg text-[#80614e]">
                  Discover the collection
                </span>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(245,229,208,0.98)_0%,rgba(245,229,208,0.8)_12%,transparent_36%)]"
              />
              <div className="absolute inset-x-0 bottom-0 z-10 px-5 pb-5 pt-8 lg:px-6 lg:pb-6">
                <h3 className="text-[1.5rem] font-medium leading-tight tracking-[0.035em] lg:text-[clamp(1.5rem,1.8vw,2rem)]">
                  {title}
                </h3>
                <span className="mt-4 flex items-center gap-2.5 text-sm font-medium uppercase tracking-[0.13em] lg:mt-5">
                  <span aria-hidden="true" className="h-px w-5 bg-current" />
                  Explore
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
