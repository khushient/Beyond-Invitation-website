-- Run once as the database owner after the contact enquiry migrations.
BEGIN;

CREATE TABLE public.website_enquiry_leads (
  enquiry_id uuid PRIMARY KEY REFERENCES public.website_contact_enquiries(id) ON DELETE RESTRICT,
  status text CHECK (status IN ('new','contacted','interested','quotation_sent','converted','lost')),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  remarks text CHECK (char_length(remarks) BETWEEN 1 AND 2000),
  reopen_reason text CHECK (char_length(btrim(reopen_reason)) BETWEEN 1 AND 500),
  quotation_amount numeric(15,2) CHECK (quotation_amount >= 0),
  quotation_reference text CHECK (char_length(quotation_reference) BETWEEN 1 AND 100),
  quotation_date date,
  order_reference text CHECK (char_length(order_reference) BETWEEN 1 AND 100),
  conversion_value numeric(15,2) CHECK (conversion_value >= 0),
  conversion_date date,
  conversion_channel text CHECK (conversion_channel IN ('website','whatsapp','phone','showroom','wholesale','other')),
  lost_reason text CHECK (lost_reason IN ('price','budget','design','stock','minimum_quantity','delivery',
    'purchased_elsewhere','not_responding','event_cancelled','event_postponed','invalid_contact','duplicate','not_interested','other')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  -- Keep a staff snapshot even if an Auth account is later removed.
  updated_by uuid,
  updated_by_label text,
  CHECK ((version = 0 AND (status IS NULL OR status = 'new') AND updated_by IS NULL AND updated_by_label IS NULL)
      OR (version > 0 AND status IS NOT NULL AND updated_by IS NOT NULL AND updated_by_label IS NOT NULL)),
  CHECK ((status IS NULL) = (updated_at IS NULL)),
  CHECK (status IS NOT DISTINCT FROM 'quotation_sent' OR
    (quotation_amount IS NULL AND quotation_reference IS NULL AND quotation_date IS NULL)),
  CHECK (CASE WHEN status = 'converted' THEN conversion_channel IS NOT NULL AND conversion_date IS NOT NULL
    AND conversion_date <= (updated_at AT TIME ZONE 'Asia/Kolkata')::date
    ELSE conversion_channel IS NULL AND conversion_date IS NULL AND conversion_value IS NULL AND order_reference IS NULL END),
  CHECK ((status IS NOT DISTINCT FROM 'lost') = (lost_reason IS NOT NULL)),
  CHECK (lost_reason IS DISTINCT FROM 'other' OR nullif(btrim(remarks),'') IS NOT NULL)
);
CREATE INDEX website_enquiry_leads_status_idx ON public.website_enquiry_leads(status, enquiry_id);

CREATE TABLE public.website_enquiry_status_history (
  enquiry_id uuid NOT NULL REFERENCES public.website_enquiry_leads(enquiry_id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  operation_id uuid NOT NULL UNIQUE,
  previous_status text CHECK (previous_status IN ('new','contacted','interested','quotation_sent','converted','lost')),
  new_status text NOT NULL CHECK (new_status IN ('new','contacted','interested','quotation_sent','converted','lost')),
  changed_at timestamptz NOT NULL,
  changed_by uuid NOT NULL,
  changed_by_label text NOT NULL,
  change_details jsonb NOT NULL CHECK (jsonb_typeof(change_details) = 'object'),
  PRIMARY KEY (enquiry_id, version),
  CHECK (previous_status IS DISTINCT FROM new_status)
);

ALTER TABLE public.website_enquiry_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_enquiry_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_enquiry_leads, public.website_enquiry_status_history
  FROM PUBLIC, anon, authenticated, service_role;

-- The trigger installation and historical backfill share one write lock.
-- No timestamp heuristic, changes to submissions or rewriting of earlier receipts.
CREATE FUNCTION public.website_enquiry_start_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.website_enquiry_leads(enquiry_id, status, updated_at)
    VALUES (NEW.id, 'new', NEW.created_at);
  RETURN NEW;
END;
$$;
CREATE TRIGGER website_enquiry_start_lead AFTER INSERT ON public.website_contact_enquiries
  FOR EACH ROW EXECUTE FUNCTION public.website_enquiry_start_lead();

INSERT INTO public.website_enquiry_leads(enquiry_id)
  SELECT id FROM public.website_contact_enquiries;

-- This projection also handles a missing left-joined row as Unreviewed.
CREATE FUNCTION public.website_enquiry_lead_json(l public.website_enquiry_leads)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'status', l.status, 'version', coalesce(l.version, 0),
    'updatedAt', l.updated_at, 'updatedBy', l.updated_by_label,
    'details', jsonb_strip_nulls(jsonb_build_object(
      'remarks', l.remarks, 'reopenReason', l.reopen_reason,
      'quotationAmount', l.quotation_amount, 'quotationReference', l.quotation_reference, 'quotationDate', l.quotation_date,
      'orderReference', l.order_reference, 'conversionValue', l.conversion_value, 'conversionDate', l.conversion_date,
      'conversionChannel', l.conversion_channel, 'lostReason', l.lost_reason
    ))
  );
$$;

CREATE FUNCTION public.website_enquiry_inbox(
  p_search text, p_requirement text, p_status text, p_before timestamptz, p_before_id uuid
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH matches AS NOT MATERIALIZED (
    SELECT e.id, e.created_at
    FROM public.website_contact_enquiries e
    LEFT JOIN public.website_enquiry_leads l ON l.enquiry_id = e.id
    WHERE (p_requirement IS NULL OR e.requirement = p_requirement)
      AND (p_status IS NULL OR l.status = p_status
        OR (p_status = 'unreviewed' AND l.status IS NULL)
        OR (p_status = 'active' AND l.status IN ('new','contacted','interested','quotation_sent')))
      AND (p_search IS NULL OR strpos(lower(concat_ws(' ', e.name, e.mobile, e.email, e.message,
        e.requirement, CASE WHEN e.requirement = 'Sagun Envelopes' THEN 'Shagun envelopes' END,
        e.sub_requirement, e.source, e.id, e.event_date, e.quantity, e.total_budget, e.budget_per_unit,
        (e.created_at AT TIME ZONE 'Asia/Kolkata')::date)), lower(p_search)) > 0)
  ), page AS (
    SELECT * FROM matches
    WHERE p_before IS NULL OR (created_at, id) < (p_before, p_before_id)
    ORDER BY created_at DESC, id DESC LIMIT 26
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM matches),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'mobile', e.mobile, 'email', e.email, 'source', e.source,
      'requirement', e.requirement, 'sub_requirement', e.sub_requirement, 'quantity', e.quantity,
      'event_date', e.event_date, 'budget_per_unit', e.budget_per_unit, 'total_budget', e.total_budget,
      'message', e.message, 'created_at', e.created_at, 'lead', public.website_enquiry_lead_json(l)
    ) ORDER BY e.created_at DESC, e.id DESC)
    FROM page p JOIN public.website_contact_enquiries e ON e.id = p.id
    LEFT JOIN public.website_enquiry_leads l ON l.enquiry_id = p.id), '[]'::jsonb));
$$;

CREATE FUNCTION public.website_enquiry_change_status(
  p_enquiry uuid, p_actor uuid, p_operation uuid, p_version integer, p_status text, p_details jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET timezone = 'Asia/Kolkata' AS $$
DECLARE
  lead public.website_enquiry_leads%ROWTYPE;
  prior public.website_enquiry_status_history%ROWTYPE;
  old_status text;
  actor_label text;
  snapshot jsonb;
  reopening boolean;
BEGIN
  IF p_actor IS NULL OR p_operation IS NULL OR p_version IS NULL OR p_version < 0
    OR p_status IS NULL OR p_status NOT IN ('new','contacted','interested','quotation_sent','converted','lost')
    OR jsonb_typeof(p_details) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('result','invalid');
  END IF;

  SELECT * INTO lead FROM public.website_enquiry_leads WHERE enquiry_id = p_enquiry FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.website_enquiry_leads(enquiry_id)
      SELECT id FROM public.website_contact_enquiries WHERE id = p_enquiry ON CONFLICT DO NOTHING;
    SELECT * INTO lead FROM public.website_enquiry_leads WHERE enquiry_id = p_enquiry FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('result','missing'); END IF;
  END IF;

  -- Check replay before version, with the row locked. A retry must have exactly
  -- the same actor, target, original version and normalized payload.
  SELECT * INTO prior FROM public.website_enquiry_status_history WHERE operation_id = p_operation;
  IF FOUND THEN
    IF prior.enquiry_id = p_enquiry AND prior.changed_by = p_actor AND prior.version = p_version + 1
      AND prior.new_status = p_status AND prior.change_details = p_details AND lead.version = prior.version THEN
      RETURN jsonb_build_object('result','saved','lead',public.website_enquiry_lead_json(lead));
    END IF;
    RETURN jsonb_build_object('result','conflict');
  END IF;
  IF lead.version <> p_version THEN RETURN jsonb_build_object('result','conflict'); END IF;
  old_status := lead.status;
  reopening := coalesce(old_status IN ('converted','lost'),false);
  IF old_status = p_status OR (reopening AND p_status IN ('converted','lost'))
    OR reopening <> (nullif(btrim(p_details->>'reopenReason'),'') IS NOT NULL)
    OR (NOT reopening AND p_details ? 'reopenReason') THEN
    RETURN jsonb_build_object('result','invalid');
  END IF;

  SELECT nullif(btrim(email),'') INTO actor_label FROM auth.users WHERE id = p_actor;
  actor_label := coalesce(actor_label, CASE WHEN p_actor = '00000000-0000-0000-0000-000000000000'
    THEN 'Local administrator' ELSE 'Staff ' || left(p_actor::text,8) END);
  UPDATE public.website_enquiry_leads SET
    status = p_status, version = version + 1, updated_at = clock_timestamp(),
    updated_by = p_actor, updated_by_label = actor_label,
    remarks = p_details->>'remarks', reopen_reason = p_details->>'reopenReason',
    quotation_amount = (p_details->>'quotationAmount')::numeric,
    quotation_reference = p_details->>'quotationReference', quotation_date = (p_details->>'quotationDate')::date,
    order_reference = p_details->>'orderReference', conversion_value = (p_details->>'conversionValue')::numeric,
    conversion_date = (p_details->>'conversionDate')::date, conversion_channel = p_details->>'conversionChannel',
    lost_reason = p_details->>'lostReason'
  WHERE enquiry_id = p_enquiry RETURNING * INTO lead;

  snapshot := public.website_enquiry_lead_json(lead);
  IF snapshot->'details' <> p_details THEN
    RAISE EXCEPTION 'Invalid lead details' USING ERRCODE = '22023';
  END IF;
  -- The transition time is also the loss time for a Lost entry.
  INSERT INTO public.website_enquiry_status_history
    (enquiry_id, version, operation_id, previous_status, new_status, changed_at, changed_by, changed_by_label, change_details)
  VALUES (p_enquiry, lead.version, p_operation, old_status, p_status, lead.updated_at, p_actor, actor_label, p_details);
  RETURN jsonb_build_object('result','saved','lead',snapshot);
END;
$$;

CREATE FUNCTION public.website_enquiry_history(p_enquiry uuid, p_before integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('lead',public.website_enquiry_lead_json(l),
    'entries',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'version', h.version, 'previousStatus', h.previous_status, 'status', h.new_status,
      'updatedAt', h.changed_at, 'updatedBy', h.changed_by_label, 'details', h.change_details
    ) ORDER BY h.version DESC)
    FROM (SELECT * FROM public.website_enquiry_status_history
      WHERE enquiry_id = p_enquiry AND (p_before IS NULL OR version < p_before)
      ORDER BY version DESC LIMIT 26) h), '[]'::jsonb))
  FROM public.website_contact_enquiries e
  LEFT JOIN public.website_enquiry_leads l ON l.enquiry_id = e.id WHERE e.id = p_enquiry;
$$;

REVOKE ALL ON FUNCTION public.website_enquiry_start_lead(),
  public.website_enquiry_lead_json(public.website_enquiry_leads),
  public.website_enquiry_inbox(text,text,text,timestamptz,uuid),
  public.website_enquiry_change_status(uuid,uuid,uuid,integer,text,jsonb),
  public.website_enquiry_history(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.website_enquiry_inbox(text,text,text,timestamptz,uuid),
  public.website_enquiry_change_status(uuid,uuid,uuid,integer,text,jsonb),
  public.website_enquiry_history(uuid,integer) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
