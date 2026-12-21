# Shopping activity

Apply these migrations once as the project database owner in the Supabase SQL Editor, in this order:

1. `migrations/20261121_website_contact_enquiries.sql`, if the existing enquiry inbox has not already been installed.
2. `migrations/20261207_shopping_activity.sql`, if shopping activity has not already been installed.
3. `migrations/20261207_shopping_activity_contacts.sql`, the new contact-link upgrade.

Do not rerun migrations already installed. The original shopping migration remains unchanged. The upgrade adds an enquiry foreign key and source timestamp to shopping sessions, plus a service-only wrapper function; it does not change products, customers' wishlists, enquiry records or orders. The application uses its existing server-only Supabase service key, also used with a purpose-specific signature for the receipt cookie.

The new SQL has not been applied to the live project by this code change. Until both shopping migrations are installed, tracking requests fail quietly and the report shows setup guidance. Apply the upgrade before deploying the updated report. The backend deliberately does not fall back to a write that silently drops an enquiry link when the new function is missing.

## Access and collection

- `/api/shopping-activity` accepts snapshots only after the current `v3:accepted` cookie choice, from the same origin, as bounded JSON. Earlier consent versions do not enable the new collection.
- A 90-day HttpOnly, SameSite=Lax browser identifier is created only when there is something to record. It is Secure in production. Its initial value is the random first request UUID so a lost first response can be retried safely.
- Signed-in ownership is verified with Supabase Auth. The client identity header only detects account changes; it cannot impersonate a user. Guests retain a session reference, with submitted contact details available only when an enquiry has been linked.
- Stored product data is limited to slugs and quantities. Product names, images and current prices are read from the catalogue for the report. Contact details are read from the linked enquiry, account or checkout; they are not copied into events or sent in shopping snapshot bodies.
- The shopping activity page and both report endpoints open directly without sign-in, role checks or an admin allowlist, matching the requested admin workflow.
- Database tables have RLS enabled, no public/customer policies, and privileges granted only to `service_role`. The recording and cleanup functions are executable only by the service role or database owner.
- The public endpoint has per-process limits of 120 requests per minute per hashed source IP and 5,000 requests per minute overall. No IP address is stored in the database. The deployment proxy must replace forwarded-IP headers. These limits are best-effort on distributed/serverless hosts; configure an edge/WAF rate limit on this endpoint if additional protection is needed.

## What the report means

The latest snapshot is the last consented state successfully observed in that browser/account. Initial contents are labelled `cart_present` / `wishlist_present`, not counted as new additions. Later snapshots derive additions, removals and quantity changes in a serialized database transaction. A request UUID retries the same payload once, and conflicting reuse is rejected. Unchanged snapshots retain an empty event receipt for idempotency without changing the session timestamp; these receipts are hidden from history.

Collection begins after consent and deployment. It cannot reconstruct earlier guest carts, recover removed wishlist items, discover unsubmitted phone numbers, or prove that a cart was abandoned. Clearing a cart after payment is a cart change, not an independently verified purchase attribution. Browser storage changes, account switches, consent changes, offline activity and blocked requests can limit completeness. Displayed catalogue prices are current reference prices, not a recorded checkout quote.

Product enrichment is bounded to 400 distinct references and six seconds per report request. Unavailable, deleted or not-yet-enriched products retain their slug with details unavailable. Contact enrichment runs in parallel with a six-second budget: at most 25 linked enquiries, 25 account reads and the latest 20 checkout records for each of at most 25 users. Source failures omit unavailable details while preserving the session.

## Phone numbers and follow-up

A successful enquiry submission, including an identical retry, can issue a signed HttpOnly `beyond_enquiry_receipt` cookie for 24 hours. It contains an enquiry reference and exact guest/account scope, never a phone number. It is SameSite=Lax and Secure in production. The popup may be submitted before the cookie choice; linking its receipt to shopping activity still requires accepted consent. An explicitly declined choice skips or clears the receipt. Failed account verification or signing leaves the enquiry saved and clears any older browser receipt instead of reusing its contact.

On the next consented snapshot, the server verifies that receipt and sends only its enquiry UUID to `record_website_shopping_snapshot_with_contact`. The wrapper calls the original snapshot function and attaches the enquiry within the same transaction. This also works for an unchanged cart or identical retry without changing the shopping timestamp or adding a contact event. A new empty browser snapshot creates no session. The latest submitted enquiry wins; an older replay cannot replace a newer contact. Deleting the enquiry clears the foreign key, while its source timestamp remains to prevent an older receipt restoring stale details.

The report chooses a valid normalized phone in this order:

1. The enquiry linked to this exact browser/account session.
2. The authenticated account's phone field, if present.
3. The latest valid customer phone among that exact user's 20 most recent checkout records, including unpaid checkouts.

Name and email use the same source preference when available. There is no email, name or IP matching and no guest-order inference. Unqualified Indian mobile numbers are converted to `+91`; explicit international numbers retain their country code. Invalid or ambiguous checkout numbers are omitted. An account phone may use Supabase's international digit format without a leading plus. These normalizations do not verify ownership, currency or availability on WhatsApp. Sources are labelled in the report. A visitor who has not supplied contact information remains without a phone number.

Guest receipts do not transfer automatically to a signed-in account, and one account's receipt cannot attach to another account. Someone who signs in after submitting as a guest may need to submit again for the new account's session. A shared guest browser can still represent more than one person; the link identifies the submitted contact for that browser, not verified personal identity. The report's call and WhatsApp links are manual actions and do not send messages automatically.

## Retention

Reports always filter to the last 90 days. Each successful recording transaction also calls bounded cleanup: up to 100 old event receipts and then up to 100 old sessions without remaining receipts. This touches only the new activity tables.

Configure a Supabase Cron job to run this SQL every 10 minutes so cleanup continues when visitor traffic stops:

```sql
SELECT public.prune_website_shopping_activity(500);
```

Each invocation removes at most 500 expired events and 500 expired sessions; repeat invocations drain larger backlogs. Sessions are removed only after their event backlog is drained to avoid an unbounded cascade. Expired records are excluded from reports while waiting for physical cleanup. Deleting an authenticated account cascades to its sessions and events.

Changing consent to Essential only stops new collection and clears both the HttpOnly visitor and enquiry receipt cookies with a same-origin DELETE request. This request does not delete previously recorded business data or the customer's actual cart/wishlist. Recorded activity ages out through the retention process above. The shopping cleanup does not delete source enquiries, accounts or orders.

## Verification

Run the local mocked client, server and admin tests before deployment. They do not contact the live database or create visitor records. After installation, verify the new tables and function permissions in the project, then use a non-production deployment with synthetic products/accounts to exercise a cart change, wishlist change, retry, sign-out and consent withdrawal. Confirm the shopping activity page and both report endpoints load without a signed-in session, and existing shopping still works when collection fails.

Both SQL migrations were also executed against an isolated in-memory Postgres engine. Checks cover validation, initial observations, deltas, empty snapshots, unchanged timestamps, retry conflicts, restricted roles, account deletion, bounded cleanup, contact-only attachment, source deletion and stale contact replays. To repeat without changing repository dependencies, run from the repository root in PowerShell:

```powershell
$shoppingSqlCheck = Join-Path $env:TEMP 'beyond-shopping-sql-check'
npm install --prefix $shoppingSqlCheck --no-save --package-lock=false @electric-sql/pglite
node scripts/check-shopping-activity-sql.cjs (Join-Path $shoppingSqlCheck 'node_modules/@electric-sql/pglite')
node scripts/check-shopping-activity-contacts-sql.cjs (Join-Path $shoppingSqlCheck 'node_modules/@electric-sql/pglite')
```

This script creates only an ephemeral in-memory database and never reads or connects to configured Supabase credentials. Local engine tests verify SQL behavior, not deployment configuration or production concurrency across network requests.
