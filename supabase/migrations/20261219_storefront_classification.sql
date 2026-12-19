-- Apply after 20261211_storefront_photos_only.sql for database-side paging.
-- Keep the existing arguments and results. Older clients can omit the new flag.
BEGIN;

DROP FUNCTION IF EXISTS public.storefront_product_page(integer, integer, text, text[], text, boolean, text, text, numeric, numeric, boolean, boolean, numeric, text, boolean, boolean, boolean, boolean, boolean);

CREATE OR REPLACE FUNCTION public.storefront_product_page(
    p_offset integer DEFAULT 0,
    p_limit integer DEFAULT 24,
    p_category text DEFAULT NULL,
    p_subjects text[] DEFAULT NULL,
    p_item_category text DEFAULT NULL,
    p_wedding_only boolean DEFAULT false,
    p_exclude_slug text DEFAULT NULL,
    p_sort text DEFAULT 'catalogue',
    p_price_min numeric DEFAULT NULL,
    p_price_max numeric DEFAULT NULL,
    p_price_max_inclusive boolean DEFAULT false,
    p_on_request boolean DEFAULT false,
    p_margin_percent numeric DEFAULT 0,
    p_filter_item_category text DEFAULT NULL,
    p_include_facets boolean DEFAULT false,
    p_wedding_collection boolean DEFAULT false,
    p_priced_only boolean DEFAULT false,
    p_price_min_exclusive boolean DEFAULT false,
    p_photos_only boolean DEFAULT false,
    p_classified_only boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
    result jsonb;
    -- Same trim characters as subject_key in v_storefront_products.
    whitespace CONSTANT text := E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
    IF p_offset IS NULL OR p_offset < 0 OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
        RAISE EXCEPTION 'Invalid storefront page range' USING ERRCODE = '22023';
    END IF;
    IF p_sort IS NULL OR p_sort NOT IN ('catalogue', 'recommended', 'newest',
            'price-asc', 'price-desc', 'generic-price-asc', 'generic-price-desc', 'discount') THEN
        RAISE EXCEPTION 'Invalid storefront sort' USING ERRCODE = '22023';
    END IF;
    IF p_margin_percent IS NULL OR p_margin_percent < 0
       OR p_margin_percent::text IN ('NaN', 'Infinity', '-Infinity') THEN
        RAISE EXCEPTION 'Invalid storefront margin' USING ERRCODE = '22023';
    END IF;
    IF p_price_min::text IN ('NaN', 'Infinity', '-Infinity')
       OR p_price_max::text IN ('NaN', 'Infinity', '-Infinity') THEN
        RAISE EXCEPTION 'Invalid storefront price range' USING ERRCODE = '22023';
    END IF;

    WITH scoped AS MATERIALIZED (
        SELECT product AS base_product,
            -- Double precision and floor(x + .5) match JavaScript's Number /
            -- Math.round calculations (numeric rounding can differ at a tie).
            CASE WHEN product.price > 0 AND p_margin_percent > 0
                 THEN floor(product.price::double precision * (1 + p_margin_percent::double precision / 100) + 0.5)
                 ELSE coalesce(product.price, 0)::double precision END AS visitor_price,
            CASE WHEN product.mrp > 0 AND p_margin_percent > 0
                 THEN floor(product.mrp::double precision * (1 + p_margin_percent::double precision / 100) + 0.5)
                 ELSE coalesce(product.mrp, 0)::double precision END AS visitor_mrp
        FROM public.v_storefront_products AS product
        WHERE (NOT p_photos_only OR product.has_photo)
          AND (NOT p_classified_only OR product.subject_key <> '' OR btrim(product.item_category, whitespace) <> '')
          -- A box can have no subject, or share a subject with cards.
          AND (NOT (p_wedding_only OR p_wedding_collection) OR (
              product.subject_key NOT IN ('potli bags', 'wedding box', 'wedding boxes')
              AND lower(btrim(coalesce(product.item_category, ''), whitespace)) NOT IN ('wedding box', 'wedding boxes')
          ))
          AND (p_category IS NULL OR product.normalized_category = p_category)
          AND (p_subjects IS NULL OR product.subject_key = ANY(p_subjects))
          AND (p_item_category IS NULL OR product.item_category = p_item_category)
          AND (NOT p_wedding_only OR product.wedding_eligible)
          AND (NOT p_wedding_collection OR product.wedding_eligible
               OR product.item_category IN ('Hindu Wedding Card', 'Wedding Card'))
          AND (p_exclude_slug IS NULL OR product.slug <> p_exclude_slug)
    ), filtered AS MATERIALIZED (
        SELECT *,
            CASE WHEN visitor_price > 0 AND visitor_mrp > visitor_price
                 THEN floor((visitor_mrp - visitor_price) / visitor_mrp * 100 + 0.5)
                 ELSE 0 END AS visitor_discount
        FROM scoped
        WHERE (p_filter_item_category IS NULL OR (base_product).item_category = p_filter_item_category)
          AND (NOT p_on_request OR visitor_price <= 0)
          AND (NOT p_priced_only OR visitor_price > 0)
          AND (p_price_min IS NULL OR
               CASE WHEN p_price_min_exclusive THEN visitor_price > p_price_min
                    ELSE visitor_price >= p_price_min END)
          AND (p_price_max IS NULL OR (
               CASE WHEN p_price_max_inclusive THEN visitor_price <= p_price_max
                    ELSE visitor_price < p_price_max END))
    ), ordered AS (
        SELECT base_product,
            row_number() OVER (ORDER BY
                CASE WHEN p_sort IN ('price-asc', 'price-desc') THEN visitor_price > 0 END DESC,
                CASE WHEN p_sort = 'price-asc' AND visitor_price > 0 THEN visitor_price
                     WHEN p_sort = 'generic-price-asc' THEN visitor_price END ASC,
                CASE WHEN p_sort = 'price-desc' AND visitor_price > 0 THEN visitor_price
                     WHEN p_sort = 'generic-price-desc' THEN visitor_price END DESC,
                CASE WHEN p_sort = 'discount' THEN visitor_discount END DESC,
                CASE WHEN p_sort IN ('recommended', 'price-asc', 'price-desc')
                           OR (p_wedding_only AND p_sort IN ('generic-price-asc', 'generic-price-desc', 'discount'))
                     THEN (base_product).has_photo END DESC,
                CASE WHEN p_sort IN ('recommended', 'price-asc', 'price-desc')
                           OR (p_wedding_only AND p_sort IN ('generic-price-asc', 'generic-price-desc', 'discount'))
                     THEN (base_product).has_price END DESC,
                (base_product).updated_at DESC NULLS LAST,
                CASE WHEN p_sort IN ('recommended', 'newest', 'price-asc', 'price-desc')
                           OR (p_wedding_only AND p_sort IN ('generic-price-asc', 'generic-price-desc', 'discount'))
                     THEN (base_product).slug END ASC,
                (base_product).id ASC
            ) AS position
        FROM filtered
    ), page AS (
        SELECT * FROM ordered ORDER BY position LIMIT p_limit OFFSET p_offset
    )
    SELECT jsonb_build_object(
        'products', coalesce((SELECT jsonb_agg(to_jsonb(base_product) ORDER BY position) FROM page), '[]'::jsonb),
        'nextOffset', CASE WHEN p_offset::bigint + p_limit < (SELECT count(*) FROM filtered)
                           THEN p_offset::bigint + p_limit ELSE NULL END,
        'total', (SELECT count(*) FROM filtered),
        'facets', CASE WHEN p_include_facets THEN (
            SELECT jsonb_build_object(
                'total', count(*),
                'types', jsonb_build_object(
                    'hindu', count(*) FILTER (WHERE (base_product).item_category = 'Hindu Wedding Card'),
                    'muslim', count(*) FILTER (WHERE (base_product).item_category = 'Wedding Card'),
                    'christian', count(*) FILTER (WHERE (base_product).item_category = 'Wedding Card')),
                'prices', jsonb_build_object(
                    'under-25', count(*) FILTER (WHERE visitor_price > 0 AND visitor_price < 25),
                    '25-50', count(*) FILTER (WHERE visitor_price >= 25 AND visitor_price < 50),
                    '50-100', count(*) FILTER (WHERE visitor_price >= 50 AND visitor_price <= 100),
                    'above-100', count(*) FILTER (WHERE visitor_price > 100),
                    'on-request', count(*) FILTER (WHERE visitor_price <= 0)))
            FROM scoped
        ) ELSE NULL END
    ) INTO result;
    RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.storefront_product_page(integer, integer, text, text[], text, boolean, text, text, numeric, numeric, boolean, boolean, numeric, text, boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_product_page(integer, integer, text, text[], text, boolean, text, text, numeric, numeric, boolean, boolean, numeric, text, boolean, boolean, boolean, boolean, boolean, boolean) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
