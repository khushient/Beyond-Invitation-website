/** Temporarily paused collections retain their products, routes and assets. */
export const SHAGUN_ENVELOPES_ENABLED = true;

export const HIDDEN_STOREFRONT_SUBJECTS = SHAGUN_ENVELOPES_ENABLED
  ? []
  : [
      "shagun envelopes",
      "sagun envelopes",
      "shagun envelope",
      "sagun envelope",
    ];

export function isStorefrontSubjectVisible(subject?: string | null): boolean {
  return !HIDDEN_STOREFRONT_SUBJECTS.includes(
    (subject ?? "").trim().toLowerCase(),
  );
}

/** A design can be classified by either field. Its group is not a category. */
export function hasStorefrontClassification(product: {
  subject?: string | null;
  itemCategory?: string | null;
}): boolean {
  return Boolean(product.subject?.trim() || product.itemCategory?.trim());
}

export function isWeddingBox(product: {
  subject?: string | null;
  itemCategory?: string | null;
}): boolean {
  return [product.subject, product.itemCategory].some((value) =>
    /^wedding box(?:es)?$/i.test(value?.trim() ?? ""),
  );
}

export function isStorefrontCollectionVisible(slug: string): boolean {
  return slug !== "shagun-envelopes" || SHAGUN_ENVELOPES_ENABLED;
}
