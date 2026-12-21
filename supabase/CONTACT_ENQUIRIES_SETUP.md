# Contact enquiries

Apply `migrations/20261121_website_contact_enquiries.sql` once in the Supabase SQL Editor before deploying this feature. The server uses the existing `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`).

The contact form saves its complete submission in `website_contact_enquiries`: name, mobile, email, website source, requirement, card type, quantity, event date, budget per piece, total budget, message (including any selected design details), and submission timestamp. A request UUID makes retries return the original receipt. Blank optional fields remain blank or null, and an entered zero budget remains zero.

Open **Contact enquiries** in the admin sidebar at `/admin/contact-enquiries` without signing in. The inbox lists newest submissions first and loads older entries in pages. `GET /api/admin/contact-enquiries` does not require a session or staff role, matching the item dashboard's deferred authentication. Anyone with the page or API URL can read the complete submitted details. Direct Supabase access remains restricted to the server key; no public RLS policies are created.

ERPNext is optional. When `ERPNEXT_URL`, `ERPNEXT_API_KEY`, and `ERPNEXT_API_SECRET` are configured, newly saved submissions are forwarded once using the existing `ERPNEXT_LEAD_*` field mappings. ERP errors or timeouts never discard the saved enquiry or return a false failure to the customer. Forwarding is best effort, with a five-second timeout and no automatic retry; the admin inbox remains the durable record.

Older submissions previously stored only in ERPNext are not copied automatically. The previous integration did not persist the website source, so importing history requires identifying the correct website records before inserting them into this table. This feature starts capturing submissions after the migration and application changes are deployed.

## Product design consultations

Apply `migrations/20261202_design_consultation_enquiries.sql` after the initial contact-enquiry migration and before deploying the product consultation form. It transactionally expands the existing requirement constraint to include `Design Consultation`, preserves existing submissions, and can be applied again safely. No new table, column, or environment variable is required. Without this migration, the database rejects consultation submissions; the application must not report those attempts as saved.

The product form submits to the same `POST /api/contact-lead` endpoint with `requirement: "Design Consultation"` and a `consultation` object containing `product: { slug, name, designNo, subject }` and optional `notes`. Name and Indian mobile number remain required; email is optional. The server bounds the product context and notes and builds the stored message itself. A submitted `message` cannot replace these details. The requirement stays `Design Consultation` for every product category, including Potli Bags; the actual category is retained in the message.

These are callback requests: the team will contact the customer within 24 hours. Customers do not select an appointment date or time. The admin inbox displays the complete product details and notes, and existing request UUID retry protection applies. The inbox's existing access policy remains unchanged. Optional ERP forwarding uses the new requirement label; configure the ERP requirement field to accept `Design Consultation` if it uses a restricted select list.

## Verification

1. Submit a contact enquiry with optional details and verify the success state.
2. Open `/admin/contact-enquiries` while signed out; verify every submitted field and the timestamp without a sign-in prompt.
3. Retry the same request UUID and body; verify only one row exists.
4. Verify that `GET /api/admin/contact-enquiries` returns submissions without session cookies and retains its no-store headers.
5. Submit a design consultation for a non-wedding product and verify its category, design number, local product page and callback notes in the admin inbox. Invalid product details and notes exceeding 1,000 characters must not be saved.
