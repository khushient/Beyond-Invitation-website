-- Apply once after 20260916_website_orders.sql. Existing payments and private links remain valid.
BEGIN;

ALTER TABLE public.website_orders
  ADD COLUMN checkout_attempt_hash text UNIQUE,
  ADD COLUMN checkout_request_hash text,
  ADD COLUMN checkout_token_salt text,
  ADD COLUMN checkout_expires_at timestamptz,
  ADD CONSTRAINT website_orders_checkout_attempt_fields CHECK (
    (checkout_attempt_hash IS NULL AND checkout_request_hash IS NULL AND checkout_token_salt IS NULL)
    OR
    (checkout_attempt_hash IS NOT NULL AND checkout_attempt_hash ~ '^[a-f0-9]{64}$'
      AND checkout_request_hash IS NOT NULL AND checkout_request_hash ~ '^[a-f0-9]{64}$'
      AND checkout_token_salt IS NOT NULL AND checkout_token_salt ~ '^[a-f0-9]{64}$')
  );

UPDATE public.website_orders SET checkout_expires_at = created_at + interval '24 hours';
ALTER TABLE public.website_orders
  ALTER COLUMN checkout_expires_at SET DEFAULT (now() + interval '24 hours'),
  ALTER COLUMN checkout_expires_at SET NOT NULL;

-- Expiry closes checkout to new initiations. Late verified captures still use
-- mark_website_order_paid, even after this deadline.
CREATE INDEX website_orders_pending_created_idx ON public.website_orders (created_at DESC, id DESC)
  WHERE payment_status = 'pending';

NOTIFY pgrst, 'reload schema';
COMMIT;
