-- Apply after the contact enquiries and shopping activity migrations, as database owner.
-- The existing snapshot function and its product-only journal remain unchanged.
BEGIN;

ALTER TABLE public.website_shopping_sessions
  ADD COLUMN contact_enquiry_id uuid REFERENCES public.website_contact_enquiries(id) ON DELETE SET NULL,
  ADD COLUMN contact_enquiry_created_at timestamptz;
CREATE INDEX website_shopping_sessions_contact_idx
  ON public.website_shopping_sessions (contact_enquiry_id) WHERE contact_enquiry_id IS NOT NULL;

COMMENT ON TABLE public.website_shopping_sessions IS
  'Last observed consented cart and wishlist per browser and authenticated owner, with an optional signed-receipt link to submitted enquiry contact details. Raw contact details remain in their source records.';

COMMENT ON COLUMN public.website_shopping_sessions.contact_enquiry_id IS
  'Enquiry referenced by a verified, owner-scoped server receipt. Phone stays in the enquiry, never in the shopping event journal.';
COMMENT ON COLUMN public.website_shopping_sessions.contact_enquiry_created_at IS
  'Source enquiry time retained after deletion to prevent an older receipt from replacing a newer submitted contact.';

CREATE FUNCTION public.record_website_shopping_snapshot_with_contact(
  p_request_id uuid, p_visitor_id uuid, p_user_id uuid, p_cart jsonb, p_wishlist text[], p_contact_enquiry_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  receipt jsonb;
  shopping_session_id uuid;
  enquiry_time timestamptz;
BEGIN
  -- Validates and serializes the visitor/owner, including identical request retries.
  -- Its advisory locks remain held for the entire wrapper transaction.
  receipt := public.record_website_shopping_snapshot(p_request_id, p_visitor_id, p_user_id, p_cart, p_wishlist);
  shopping_session_id := (receipt->>'session_id')::uuid;
  IF shopping_session_id IS NULL OR p_contact_enquiry_id IS NULL THEN RETURN receipt; END IF;

  -- The service passes only an id read from a valid signed, exact-owner receipt.
  -- A deleted enquiry is harmless; lock an existing one against concurrent deletion.
  SELECT created_at INTO enquiry_time FROM public.website_contact_enquiries
  WHERE id = p_contact_enquiry_id FOR KEY SHARE;
  IF NOT FOUND THEN RETURN receipt; END IF;

  UPDATE public.website_shopping_sessions AS s
  SET contact_enquiry_id = p_contact_enquiry_id, contact_enquiry_created_at = enquiry_time
  WHERE s.id = shopping_session_id AND s.visitor_id = p_visitor_id
    AND s.user_id IS NOT DISTINCT FROM p_user_id
    AND (
      s.contact_enquiry_created_at IS NULL
      OR enquiry_time > s.contact_enquiry_created_at
      OR (enquiry_time = s.contact_enquiry_created_at AND s.contact_enquiry_id IS NOT NULL
          AND p_contact_enquiry_id > s.contact_enquiry_id)
    );
  -- Contact attachment neither changes the shopping timestamp nor adds a journal event.
  RETURN receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.record_website_shopping_snapshot_with_contact(uuid, uuid, uuid, jsonb, text[], uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_website_shopping_snapshot_with_contact(uuid, uuid, uuid, jsonb, text[], uuid)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
