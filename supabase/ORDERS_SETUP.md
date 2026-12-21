# Website orders and Razorpay

Checkout now stores orders in Supabase, including guest orders. The order, verification and webhook routes no longer create ERPNext customers, Sales Orders or Payment Entries.

## Required setup

1. In the Supabase SQL Editor, apply [20260916_website_orders.sql](migrations/20260916_website_orders.sql) and then [20261219_checkout_attempts.sql](migrations/20261219_checkout_attempts.sql) as the database owner. Run each migration **once**. If you already ran the checkout SQL with the four `checkout_*` columns and pending index, skip the second migration too.
2. Under Supabase **Settings > API Keys**, copy a **secret key** into the server environment as `SUPABASE_SECRET_KEY`. A legacy `service_role` key is also supported through `SUPABASE_SERVICE_ROLE_KEY`. Use one of these, not the public/anon key. These credentials must never have a `NEXT_PUBLIC_` prefix. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).
3. In Razorpay, configure the public HTTPS webhook URL `https://www.beyondinvitation.co.in/api/razorpay/webhook` for `payment.captured` and `order.paid`. Set the same webhook secret in `RAZORPAY_WEBHOOK_SECRET`. Configure test and live modes separately; for local webhook testing use a public tunnel to the local server. Localhost itself is not reachable by Razorpay.
4. Use automatic capture in Razorpay, or capture authorized payments through your existing operational process. This application does not initiate capture. It marks an order paid only after the Payments API reports `captured`. See [Razorpay checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhooks](https://razorpay.com/docs/webhooks/).
5. Restart `npm run dev`. Set the same server variables in the hosting environment and redeploy for production.

```env
# Already used for the catalogue and account sessions:
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-existing-public-key

# New: server-only order storage (or use SUPABASE_SERVICE_ROLE_KEY):
SUPABASE_SECRET_KEY=your-supabase-secret-key

RAZORPAY_KEY_ID=your-razorpay-key-id
RAZORPAY_KEY_SECRET=your-razorpay-key-secret
RAZORPAY_WEBHOOK_SECRET=your-webhook-secret
```

`RAZORPAY_KEY_ID` is preferred. Existing `NEXT_PUBLIC_RAZORPAY_KEY_ID` configurations remain supported as a fallback. If both are set, the server key takes precedence. Use the matching `RAZORPAY_KEY_SECRET` from the same Razorpay account and mode. The order API sends the selected public key ID to Checkout; the secret stays on the server.

Run `npm run checkout:check` to check credentials and the order-table schema without creating an order or taking payment. It loads local environment files using Next.js precedence; `npm run checkout:check -- --env-only` checks only the current process environment. A local pass does not validate Vercel's configuration. After changing Vercel environment variables, redeploy. Unexpected order failures log `Checkout failed` with the failing stage and provider error code, without customer data or credentials.

The public Supabase key cannot create tables or perform trusted payment writes. Keep the Supabase server key and Razorpay webhook secret configured in each deployment. Deploy the browser and order API together. Older tabs without an attempt ID must refresh before payment.

## Stored data and access

`website_orders` contains one row per checkout attempt:

- `id`: UUID website order reference, also sent to Razorpay as the receipt and `notes.websiteOrderId`.
- `user_id`: verified Supabase Auth ID when signed in; null for guests. The checkout email never determines account ownership.
- Customer name, email, phone, shipping address and order notes.
- `items`: complete cart snapshot with `itemCode`, `name`, `basePrice`, `price` (INR per unit) and `quantity`. The prices come from the server's catalogue lookup.
- `amount_paise`, `currency`, optional referral code and commission in paise.
- Unique Razorpay order/payment IDs, `payment_status` (`pending` or `paid`), creation time and first payment-confirmation time.

RLS permits authenticated customers to read only their own rows. Public clients cannot insert, update or delete orders or call the payment-update function. Guests cannot query order rows. Writes use a separate server-only Supabase client without a customer's session and with uncached requests. Deleting an Auth user removes the account link while retaining the order record. See [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

The existing `/my-orders` page remains an order-help page. This change establishes order storage; it does not add an order-history interface or import legacy ERPNext orders. Contact-lead and referral integrations elsewhere in the repository still contain legacy ERPNext code.

## Payment flow and recovery

1. The server validates the customer and calculates the cart total from the Supabase catalogue.
2. It saves the full pending website order before creating a Razorpay order. Missing credentials/table or a failed insert stop checkout before Razorpay is called.
3. It creates a Razorpay order with the website reference, links that ID in Supabase, and only then returns the checkout details. A failed link never opens checkout. Failed/abandoned attempts can remain pending; a pending row is not proof of payment.
4. The browser callback verifies the Razorpay checkout signature. The server fetches the payment from Razorpay and compares the payment ID, order ID, amount and currency against the stored order.
5. Captured payments are recorded with `mark_website_order_paid`. The function locks the row, checks its amount/currency, prevents a different payment from replacing an existing payment, and preserves the first `paid_at` on repeated calls.
6. Authorized payments and temporary storage/API failures show **Payment confirmation pending** with the payment reference and instructions not to pay again. The webhook provides recovery if the browser closes or immediate confirmation fails.
7. The webhook verifies the exact raw-body signature before processing. It uses the same payment reconciliation and returns a non-2xx response on failure so Razorpay can retry.

The two systems do not share a transaction. A gateway creation/link failure can leave an unpaid pending row, and a paid notification can arrive while storage is unavailable. Monitor webhook delivery failures in Razorpay and replay failed deliveries after restoring service. Do not manually mark an order paid based only on a browser message. Refund, cancellation, inventory and invoicing workflows are not implemented by this migration. Staff can create Shiprocket orders through the separately protected [order shipping workflow](../docs/SHIPPING.md); it uses the existing JSONB snapshot and does not need a new migration.

## Checkout retries and expiry

The browser generates 32 random bytes and sends them as a 64-character lowercase hex `checkoutAttemptId` in the JSON request body. Treat it as a secret. A tab stores it under a fingerprint of the submitted checkout, so refreshes, dismissals and uncertain responses can reuse it. With browser storage disabled, reuse lasts only until a page reload. Separate tabs or different details can have separate attempts.

PostgreSQL enforces uniqueness on `checkout_attempt_hash`. The server checks `checkout_request_hash` against the normalized customer, verified user, referral, resolved cart, delivery charge, courier and payment context. The raw ID and the row's random `checkout_token_salt` reproduce separate private receipt and tracking tokens. The database retains their hashes. Existing links keep working.

| Outcome | Action |
| --- | --- |
| Linked, unpaid order | Reuse the same gateway order after checking its [payments](https://razorpay.com/docs/api/orders/fetch-payments/). Only absent or failed payments may retry. |
| Unlinked order | Search Razorpay [by receipt](https://razorpay.com/docs/api/orders/fetch-all/). Recover only a single exact match with the correct notes, amount and currency. An ambiguous or unavailable lookup blocks checkout. |
| `CHECKOUT_IN_PROGRESS` | Wait a minute, then retry with the same ID. After 60 seconds one caller can claim recovery using the pending snapshot's `checkoutRetryAt`. A fresh empty lookup permits creation with the original receipt. |
| `CHECKOUT_PAID` or `PAYMENT_PENDING` | Do not pay again. Check the payment reference and webhook status. |
| `CHECKOUT_CONFLICT` or `CHECKOUT_EXPIRED` | Review the order and any previous payment before explicitly starting a fresh attempt. |

`checkout_expires_at` defaults to 24 hours after creation. Expiry blocks new initiations and hides the pending row in My Account. It does not delete the record, cancel a gateway transaction or prevent a late verified capture. The payment status remains `pending` until confirmation. No scheduled cleanup job is needed.

## Staff reconciliation

Open **Orders → Payment reconciliation** at `/admin/orders/reconciliation`. Both the page and `GET /api/admin/orders/reconciliation` require the existing shipping staff permission, either an administrator role in trusted Supabase app metadata or a user UUID in `ADMIN_USER_IDS`. The report is read-only. It cannot capture, refund, link or mark an order paid.

Use `filter=pending` (default), `expired`, `unlinked` or `paid`. Each page checks up to ten orders. Pass the URL-encoded `nextCursor` as `cursor` for older orders. A full website order UUID or linked Razorpay order ID in `reference` searches across statuses. The report omits customer details, keys and private links.

- **Captured and pending** means staff should check the amount and IDs in Razorpay, inspect webhook delivery and replay failed events after resolving the cause.
- **Authorized** means capture has not been confirmed. Follow the existing capture process.
- **Missing gateway link** means staff should compare the website UUID with the Razorpay receipt. A matching order found by receipt appears for review without changing the database.
- **Different key, unavailable or conflicting details** require investigation. A failed lookup does not establish that a payment failed.

## Installation checks

```sql
select relrowsecurity
from pg_class where oid = 'public.website_orders'::regclass;
-- true

select policyname, cmd, roles from pg_policies
where schemaname = 'public' and tablename = 'website_orders';
-- One SELECT policy for authenticated owners. No public write policies.

select id, payment_status, amount_paise, currency,
       razorpay_order_id, razorpay_payment_id, created_at, paid_at
from public.website_orders order by created_at desc limit 20;
```

## Validation

`npm test` includes checkout retries, browser storage, concurrent requests, expired orders, late webhook confirmation and staff report access using mocked services. Set `CHECKOUT_PGLITE_PATH` to the absolute directory of an installed `@electric-sql/pglite` package to also exercise both migrations, attempt uniqueness, expiry and late payment replay in isolated PostgreSQL. These tests do not use production connections or make payments.

After applying the migration and configuring the secrets, use Razorpay test mode to complete one guest checkout and one signed-in checkout. Confirm the saved cart/address, unique payment reference and `paid` status in Supabase. Redeliver the captured webhook and verify that it leaves the same order/payment/timestamp intact. Also test closing the browser after payment to confirm webhook recovery.
