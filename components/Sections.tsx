import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import type { Category } from "@/types";
import {
  BUSINESS_ADDRESS_TEXT,
  BUSINESS_DESCRIPTION,
  CONTACT,
} from "@/lib/site-config";
import {
  isStorefrontCollectionVisible,
  SHAGUN_ENVELOPES_ENABLED,
} from "@/lib/storefront-availability";

/* ------------------------------------------------------------------ */
/* Shared building blocks */
/* ------------------------------------------------------------------ */

/** Tracked-out uppercase eyebrow label used above section titles. */
function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm font-semibold uppercase tracking-[0.1em] text-amber-700">
      {children}
    </p>
  );
}

/** Standard section heading: eyebrow + serif title + hairline rule. */
function SectionHeading({
  eyebrow,
  title,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  align?: "center" | "left";
}) {
  return (
    <div
      className={`mb-10 ${align === "center" ? "text-center" : "text-left"}`}
    >
      <Eyebrow>{eyebrow}</Eyebrow>

      <h2 className="mt-3 font-serif text-3xl text-stone-950 sm:text-4xl md:text-5xl">
        {title}
      </h2>

      <div
        className={`mt-5 h-px w-24 bg-amber-700/40 ${
          align === "center" ? "mx-auto" : ""
        }`}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sections */
/* ------------------------------------------------------------------ */

/** Static hero banner legacy export — kept for compatibility. */
export function Hero() {
  const stats = [
    { num: "40,000+", label: "Happy Customers" },
    { num: "5,000+", label: "Unique Designs" },
    { num: "11", label: "Stores" },
    { num: "6", label: "Cities" },
  ];

  return (
    <section className="relative overflow-hidden bg-stone-950 px-4 py-24 text-white sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <Eyebrow>New Collection 2026</Eyebrow>

          <h1 className="mt-5 max-w-3xl font-serif text-4xl leading-tight sm:text-5xl md:text-6xl">
            Beautiful wedding invitations for every occasion
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-8 text-stone-300">
            Handcrafted with intention — from the understated to the opulent,
            find the card that speaks your heart.
          </p>

          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              href="/collections/wedding"
              className="rounded-full bg-white px-6 py-3 text-base font-semibold text-stone-950 transition hover:bg-amber-100"
            >
              Explore Collection →
            </Link>

            <Link
              href="/collections/luxe"
              className="rounded-full border border-white/30 px-6 py-3 text-base font-semibold text-white transition hover:bg-white hover:text-stone-950"
            >
              View Luxe Range
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:gap-4">
          {stats.map((s) => (
            <div
              key={s.label}
              className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur sm:rounded-3xl sm:p-6"
            >
              <p className="font-serif text-2xl text-white sm:text-3xl">
                {s.num}
              </p>
              <p className="mt-2 text-base text-stone-300">{s.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Shop by Category section. */
export function CelebrationGrid({
  categories: _categories,
}: {
  categories: Category[];
}) {
  const categoryItems = [
    {
      name: "Bengali Cards",
      slug: "wedding-card-bengali",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794916798/Bengali_Wedding_Cards_Showcase_wm8wi7.png",
    },
    {
      name: "Hindu Wedding Cards",
      slug: "wedding-card-hindu",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794915536/Hindu_Wedding_Cards_Arch_odb81j.png",
    },
    {
      name: "Muslim Wedding Cards",
      slug: "wedding-card-muslim",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794916227/ChatGPT_Image_Nov_17_2026_05_11_59_PM_gb4jqf.png",
    },
    {
      name: "Christian Wedding Cards",
      slug: "wedding-card-christian",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794916360/Christian_Wedding_Cards_Arch_shus73.png",
    },
    {
      name: "Shagun Envelopes",
      slug: "shagun-envelopes",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794916467/Luxury_Shagun_Envelopes_Collection_uxraxx.png",
    },
    {
      name: "Shagun Boxes",
      slug: "shagun-boxes",
      image:
        "https://res.cloudinary.com/dhbevwau9/image/upload/v1794916551/Luxury_Shagun_Gift_Boxes_tv0s1h.png",
    },
  ].filter((category) => isStorefrontCollectionVisible(category.slug));

  return (
    <section
      aria-labelledby="browse-by-event-heading"
      className="bg-[#fcf7f0] px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20 xl:px-[2.15%] xl:pb-[clamp(112px,13.9vw,250px)] xl:pt-[clamp(96px,10.2vw,184px)]"
    >
      <div className="mx-auto max-w-[1728px]">
        <h2
          id="browse-by-event-heading"
          className="text-center [font-family:'Times_New_Roman',Times,serif] text-[2.625rem] font-normal leading-[1.1] tracking-[-0.035em] text-[#70070b] sm:text-[3.75rem] xl:text-[clamp(4rem,5vw,5.625rem)]"
        >
          Browse By Event
        </h2>

        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 flex h-[30px] w-[220px] items-center gap-2 text-[#dfa566] sm:w-[300px]"
        >
          <span className="h-px flex-1 bg-current" />
          <svg
            viewBox="0 0 48 32"
            className="h-[30px] w-[44px] shrink-0 fill-none stroke-current"
            strokeWidth="0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M24 27C15 20 17 10 24 2c7 8 9 18 0 25Z" />
            <path d="M24 27C12 25 8 16 10 8c10 2 15 8 14 19Zm0 0c12-2 16-11 14-19-10 2-15 8-14 19Z" />
            <path d="M24 27C12 30 5 24 2 17c10-2 18 1 22 10Zm0 0c12 3 19-3 22-10-10-2-18 1-22 10Z" />
            <path d="M24 27C16 23 12 14 17 5m7 22c8-4 12-13 7-22M24 7v20m-6 1 6 3 6-3" />
          </svg>
          <span className="h-px flex-1 bg-current" />
        </div>

        <div
          className={`mt-9 grid grid-cols-2 gap-x-3 gap-y-6 sm:mt-12 sm:grid-cols-3 sm:gap-x-4 xl:mt-[48px] xl:gap-x-[0.84vw] ${SHAGUN_ENVELOPES_ENABLED ? "xl:grid-cols-6" : "xl:grid-cols-5"}`}
        >
          {categoryItems.map((cat) => (
            <Link
              key={cat.slug}
              href={
                cat.slug === "shagun-boxes"
                  ? "/wedding-boxes"
                  : `/collections/${cat.slug}`
              }
              aria-label={cat.name}
              className="group flex min-w-0 flex-col text-center outline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#70070b]"
            >
              <div className="rounded-t-full rounded-b-[24px] border border-[#e9b17c] p-[3px]">
                <div className="relative aspect-[183/269] overflow-hidden rounded-t-full rounded-b-[20px]">
                  {cat.image && (
                    <Image
                      src={cat.image}
                      alt={cat.name}
                      fill
                      sizes={
                        SHAGUN_ENVELOPES_ENABLED
                          ? "(min-width: 1800px) 267px, (min-width: 1280px) calc(15.25vw - 8px), (min-width: 640px) calc(33.333vw - 35px), calc(50vw - 30px)"
                          : "(min-width: 1800px) 326px, (min-width: 1280px) calc(18.468vw - 8px), (min-width: 640px) calc(33.333vw - 35px), calc(50vw - 30px)"
                      }
                      className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
                    />
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Trust strip with delivery / quality highlights. */
export function FeatureStrip() {
  const items = [
    { title: "Custom Printing", sub: "Your names & details" },
    { title: "Pan-India Delivery", sub: "Every state covered" },
    { title: "Premium Quality", sub: "Finest paper & inks" },
    { title: "Bulk Discounts", sub: "Save more on larger orders" },
  ];

  return (
    <section className="bg-[#85172b] px-4 py-10 text-white sm:px-6 sm:py-12 lg:px-8 lg:py-14">
      <div className="mx-auto max-w-7xl">
        <h2 className="sr-only">Wedding invitation services</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((it, i) => (
            <div
              key={it.title}
              className="group flex min-h-[130px] flex-col rounded-2xl border border-white/15 bg-white/[0.04] p-4 transition-all duration-300 hover:-translate-y-1 hover:border-[#e6c27a]/70 hover:bg-white/[0.07] sm:min-h-[145px] sm:p-5 lg:min-h-[155px]"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#e6c27a]/50 text-sm font-semibold text-[#f3d99b] sm:h-9 sm:w-9">
                  0{i + 1}
                </span>

                <span className="h-px flex-1 bg-gradient-to-r from-[#e6c27a]/60 to-transparent" />
              </div>

              <div className="mt-auto pt-4">
                <h3 className="font-serif text-lg leading-snug text-white sm:text-xl lg:text-2xl">
                  {it.title}
                </h3>

                <p className="mt-2 text-base leading-6 text-white/85">
                  {it.sub}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Why choose us section. */
export function WhyUs() {
  const cards = [
    {
      no: "01",
      title: "Unbeatable Quality",
      text: "We use the finest paper and superior printing techniques to craft invitations that exude quiet elegance.",
    },
    {
      no: "02",
      title: "Exclusive Designs",
      text: "Our studio draws a diverse range of original designs, blending tradition with a restrained, modern hand.",
    },
    {
      no: "03",
      title: "A Personal Touch",
      text: "Every invitation is shaped around your style and theme — considered, never templated.",
    },
  ];

  return (
    <section className="bg-white px-4 py-20 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Why choose us"
          title="Wedding Card Manufacturer in Kolkata"
        />

        <p className="mx-auto mb-10 max-w-3xl text-center text-base leading-8 text-stone-600 sm:text-lg">
          {BUSINESS_DESCRIPTION}{" "}
          <Link
            href="/about"
            className="text-amber-800 underline underline-offset-4"
          >
            Read our story
          </Link>
          . For business sourcing, explore{" "}
          <Link
            href="/wholesale"
            className="text-amber-800 underline underline-offset-4"
          >
            wholesale wedding cards
          </Link>{" "}
          for dealers, retailers and resellers.
        </p>

        <div className="grid gap-6 md:grid-cols-3">
          {cards.map((c) => (
            <div
              key={c.no}
              className="rounded-[1.5rem] border border-stone-200 bg-[#fbf7f0] p-6 sm:rounded-[2rem] sm:p-8"
            >
              <p className="font-serif text-4xl text-amber-700">{c.no}</p>

              <h3 className="mt-6 font-serif text-2xl text-stone-950">
                {c.title}
              </h3>

              <p className="mt-4 leading-7 text-stone-600">{c.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Customer testimonials. */
export function Testimonials() {
  const reviews = [
    {
      text: "Our wedding cards turned out beautiful and elegant. The paper and print quality were excellent, and everything arrived on time.",
      author: "Aishwarya & Nikhil",
      location: "Bangalore",
    },
    {
      text: "We wanted matching cards for a traditional theme. The team helped us customise the design and the result was simply perfect.",
      author: "Kavya & Suresh",
      location: "Coimbatore",
    },
    {
      text: "We wanted something simple yet refined, and the team understood exactly what we were after. A genuinely stress-free experience.",
      author: "Mathew & Ria",
      location: "Kochi",
    },
  ];

  return (
    <section className="bg-[#f8f2ea] px-4 py-20 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading eyebrow="Loved by families" title="Kind Words" />

        <div className="grid gap-6 md:grid-cols-3">
          {reviews.map((r) => (
            <div
              key={r.author}
              className="rounded-[2rem] bg-white p-8 shadow-sm"
            >
              <p className="text-base tracking-[0.1em] text-amber-600">★★★★★</p>

              <blockquote className="mt-5 leading-8 text-stone-700">
                “{r.text}”
              </blockquote>

              <div className="mt-6">
                <p className="font-semibold text-stone-950">{r.author}</p>
                <p className="text-base text-stone-500">{r.location}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Milestone counters band. */
export function Milestones() {
  const items = [
    { num: "40,000+", label: "Happy Customers" },
    { num: "350K+", label: "Instagram Family" },
    { num: "11", label: "Stores" },
    { num: "6", label: "Cities" },
  ];

  return (
    <section className="bg-stone-950 px-4 py-16 text-white sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="text-center">
            <p className="font-serif text-4xl text-white">{it.num}</p>
            <p className="mt-2 text-base text-stone-300">{it.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OurShowroom() {
  return (
    <section
      data-no-text-motion
      aria-labelledby="visit-us-heading"
      className="relative isolate flex min-h-[440px] items-center justify-center overflow-hidden bg-stone-950 px-6 py-20 text-center text-white sm:min-h-[480px] sm:px-10 lg:min-h-[clamp(480px,32vw,640px)]"
    >
      <Image
        src="/showroom.jpeg"
        alt="Beyond Invitation Kolkata showroom"
        width={1086}
        height={1448}
        sizes="100vw"
        className="absolute inset-0 h-full w-full object-cover object-center sm:object-[50%_40%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/60 to-black/55"
      />
      <div className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-4 flex items-center justify-center gap-4 sm:gap-6">
          <span aria-hidden="true" className="h-px w-12 bg-white/60 sm:w-28" />
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-white/90">
            Visit Us
          </p>
          <span aria-hidden="true" className="h-px w-12 bg-white/60 sm:w-28" />
        </div>

        <h2
          id="visit-us-heading"
          className="text-[2.375rem] font-medium leading-[1.15] tracking-[0.015em] text-white sm:text-5xl lg:text-[clamp(3rem,3.3vw,4rem)]"
        >
          Our Showroom in <span className="text-[#efc45c]">Kolkata</span>
        </h2>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-7 tracking-[0.025em] text-white/90 sm:text-lg">
          {BUSINESS_ADDRESS_TEXT}
        </p>

        <a
          href={CONTACT.googleMaps}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-8 inline-flex min-h-14 min-w-[180px] items-center justify-center border-2 border-white px-8 py-3 text-sm font-semibold uppercase tracking-[0.1em] text-white transition-colors hover:bg-white hover:text-stone-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
        >
          View on Maps
        </a>
      </div>
    </section>
  );
}
