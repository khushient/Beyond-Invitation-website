# Contact enquiries

Apply `migrations/20261121_website_contact_enquiries.sql` once in the Supabase SQL Editor before deploying this feature. The server uses the existing `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`).

The contact form saves its complete submission in `website_contact_enquiries`: name, mobile, email, website source, requirement, card type, quantity, event date, budget per piece, total budget, message (including any selected design details), and submission timestamp. A request UUID makes retries return the original receipt. Blank optional fields remain blank or null, and an entered zero budget remains zero.

Open **Contact enquiries** in the admin sidebar at `/admin/contact-enquiries`. The inbox and its API require [administrator access](../docs/ADMIN_ACCESS_SETUP.md). The inbox lists newest submissions first and loads older entries in pages. Direct Supabase access remains restricted to the server.

ERPNext is optional. When `ERPNEXT_URL`, `ERPNEXT_API_KEY`, and `ERPNEXT_API_SECRET` are configured, newly saved submissions are forwarded once using the existing `ERPNEXT_LEAD_*` field mappings. ERP errors or timeouts never discard the saved enquiry or return a false failure to the customer. Forwarding is best effort, with a five-second timeout and no automatic retry; the admin inbox remains the durable record.

Older submissions previously stored only in ERPNext are not copied automatically. The previous integration did not persist the website source, so importing history requires identifying the correct website records before inserting them into this table. This feature starts capturing submissions after the migration and application changes are deployed.

## Product design consultations

Apply `migrations/20261202_design_consultation_enquiries.sql` after the initial contact-enquiry migration and before deploying the product consultation form. It transactionally expands the existing requirement constraint to include `Design Consultation`, preserves existing submissions, and can be applied again safely. No new table, column, or environment variable is required. Without this migration, the database rejects consultation submissions; the application must not report those attempts as saved.

The product form submits to the same `POST /api/contact-lead` endpoint with `requirement: "Design Consultation"` and a `consultation` object containing `product: { slug, name, designNo, subject }` and optional `notes`. Name and Indian mobile number remain required; email is optional. The server bounds the product context and notes and builds the stored message itself. A submitted `message` cannot replace these details. The requirement stays `Design Consultation` for every product category, including Potli Bags; the actual category is retained in the message.

These are callback requests: the team will contact the customer within 24 hours. Customers do not select an appointment date or time. The admin inbox displays the complete product details and notes, and existing request UUID retry protection applies. The inbox's existing access policy remains unchanged. Optional ERP forwarding uses the new requirement label; configure the ERP requirement field to accept `Design Consultation` if it uses a restricted select list.

## Lead management

See [Lead management setup and rollback](ENQUIRY_LEADS_SETUP.md) for the Phase 2 migration, status rules, server-side filters, audit history and staging checks.

## Admin dashboard summary

After the table and design consultation migrations above, apply [20261222_contact_enquiry_summary.sql](migrations/20261222_contact_enquiry_summary.sql) as the database owner in the Supabase SQL Editor before releasing the updated dashboard. The migration can be reapplied. It adds one read-only, service-role RPC and reloads the PostgREST schema cache. It leaves tables, records, grants on the enquiry table and RLS policies unchanged. No new configuration is needed.

`GET /api/admin/contact-enquiries/summary` requires Admin or Super Admin access and returns only aggregate values and the database timestamp. It uses one statement over the full table, independent of the inbox cursor, search and filters. The function runs in `Asia/Kolkata`.

| Card | Calculation |
| --- | --- |
| Total Enquiries | Count all rows of every requirement type. |
| Today's Enquiries | Count from midnight through the snapshot time. Compare with yesterday from midnight through the same clock time. |
| Last 7 Days | Count from midnight six days ago through the snapshot. Compare with midnight 13 days ago through the same clock time seven days ago. |
| Design Consultations | Count rows with requirement `Design Consultation` and divide by the all-time total for the share. |
| Upcoming Events | Count enquiries with a calendar date from today through today plus 29 days, inclusive. Missing dates do not qualify. |

Changes use `100 × (current − previous) / previous`. Percentages round to one decimal. A zero denominator produces a null percentage and a neutral label. Refresh updates both sections. A missing RPC or failed summary request leaves the inbox available.

### Local summary checks

The SQL test uses the existing [isolated PGlite setup](../docs/ADMIN_ACCESS_TECHNICAL.md#local-checks). With `ADMIN_PGLITE_PATH` pointing at that package, run `node --test tests/contact-enquiry-summary.test.cjs tests/contact-enquiry-summary-client.test.cjs`. All SQL runs in memory. The tests need no Supabase credentials.

### Staging checklist

- [ ] On a production-mode staging build, verify that the summary endpoint returns 401 for a signed-out visitor, 403 for a customer and 200 with `Cache-Control: private, no-store` for both staff roles.
- [ ] Use a staging dataset with over 25 enquiries. Check the five global figures against the table at the displayed IST time. Check empty data, midnight, comparison cutoffs and events dated yesterday, today, day 29 and day 30.
- [ ] Check the row of five cards on desktop, wrapping on tablet and two columns at 375 px. Confirm the summary stays unchanged when loading another page, searching or filtering.
- [ ] Throttle the initial summary request to check skeletons. Block it to check that the list works. Refresh with previously loaded figures, confirm they remain visible, then unblock and retry the summary.

## Verification

1. Submit a contact enquiry with optional details and verify the success state.
2. Open `/admin/contact-enquiries` while signed out. Sign in as an administrator and verify the submitted fields and timestamp.
3. Retry the same request UUID and body; verify only one row exists.
4. Verify that `GET /api/admin/contact-enquiries` returns 401 without cookies, 403 for customers and a private, uncached inbox for staff.
5. Submit a design consultation for a non-wedding product and verify its category, design number, local product page and callback notes in the admin inbox. Invalid product details and notes exceeding 1,000 characters must not be saved.
