-- Apply after 20261202_design_consultation_enquiries.sql as the database owner.
BEGIN;

CREATE OR REPLACE FUNCTION public.website_contact_enquiry_summary()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
SET timezone = 'Asia/Kolkata'
AS $$
  -- All cutoffs use one database clock. Compare the same elapsed portion of
  -- the final day in each period, even across a month or year boundary.
  WITH bounds AS MATERIALIZED (
    SELECT statement_timestamp() AS as_of,
           date_trunc('day', statement_timestamp()) AS midnight,
           statement_timestamp()::date AS local_date
  ), counts AS (
    SELECT
      count(*) AS total,
      count(*) FILTER (WHERE created_at BETWEEN midnight AND as_of) AS today,
      count(*) FILTER (WHERE created_at BETWEEN midnight - interval '1 day'
                                              AND as_of - interval '1 day') AS yesterday,
      count(*) FILTER (WHERE created_at BETWEEN midnight - interval '6 days' AND as_of) AS week,
      count(*) FILTER (WHERE created_at BETWEEN midnight - interval '13 days'
                                              AND as_of - interval '7 days') AS prior_week,
      count(*) FILTER (WHERE requirement = 'Design Consultation') AS consultations,
      count(*) FILTER (WHERE event_date >= local_date AND event_date < local_date + 30) AS upcoming
    FROM public.website_contact_enquiries CROSS JOIN bounds
  )
  SELECT jsonb_build_object(
    'total', total,
    'today', today,
    'todayChange', round(100.0 * (today - yesterday) / nullif(yesterday, 0), 1),
    'lastSevenDays', week,
    'lastSevenDaysChange', round(100.0 * (week - prior_week) / nullif(prior_week, 0), 1),
    'designConsultations', consultations,
    'consultationShare', round(100.0 * consultations / nullif(total, 0), 1),
    'upcomingEvents', upcoming,
    'updatedAt', (SELECT as_of FROM bounds)
  )
  FROM counts;
$$;

REVOKE ALL ON FUNCTION public.website_contact_enquiry_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.website_contact_enquiry_summary() TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
