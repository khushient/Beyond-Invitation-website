# Admin access implementation and verification

For the role matrix, Netlify and Supabase setup, transition, daily tasks and owner recovery, see [Admin access setup](ADMIN_ACCESS_SETUP.md).

## Local development

Run `npm run dev` and open [the admin workspace](http://localhost:3000/admin). The dev server binds to localhost. Direct loopback requests to admin pages and APIs use a temporary Super Admin identity without signing in. Storefront and account sign-in stay unchanged. Production builds and hosted deployments still require a verified administrator.

Keep the dev server private and use a development database. The dashboard reads and writes the configured Supabase project. The local identity has a zero UUID and no Auth account. Operations that require a real account or a configured owner UUID, including staff role changes, still enforce those database checks.

## Authorization boundaries outside local development

- Every existing admin page invokes `adminPage` on the server. It checks access before creating the protected subtree, including the dynamic blog editor and the server-rendered payment report. Guests go to `/sign-in?next=…`. Authenticated customers receive an Access Denied screen. The page validates the destination through the same helper as the existing password and Google sign-in paths.
- The admin layout forces dynamic rendering. Middleware refreshes expiring cookies and sets private, no-store headers. Its refresh-only session read never supplies an identity or role. The account page reuses its own verified user when deciding whether to show the dashboard link.
- Every admin HTTP method uses `withAdminApi`. Server services check `requireAdmin` or `requireSuperAdmin` where they access private data. The existing `getFulfillmentAdmin` is an alias of the same guard. The current repository has no administrative Next.js Server Actions. Apply the guard inside any future action before reading or writing data.
- The server calls [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser) with caching disabled. The server trusts the current Auth response, never the role cached in the login cookie, a browser-supplied actor ID, or user-editable metadata. React memoization is scoped to the Server Component render. Route handlers use Node AsyncLocalStorage for their own authorized call chain. The reusable service client holds no user session.
- Anonymous, deleted or currently banned users cannot use admin functions. For an active account, an owner UUID in `SUPER_ADMIN_USER_IDS` wins. Otherwise `app_metadata.role = admin` authorizes staff. A legacy UUID in `ADMIN_USER_IDS` also authorizes staff unless the stored role is explicitly `customer`. Revocation writes that value. An ordinary role cannot elevate an account to Super Admin.
- Admin API reads and writes are private and uncached. Existing write Origin checks remain in place. Management requests require a matching Origin for POST and PATCH, bounded JSON and allowlisted fields. Unauthorized API calls return 401 for a missing session or 403 for insufficient access. Input errors return 400, missing accounts 404, stale or ineligible confirmations 409, throttling 429 and unavailable services 503. Existing media type and upload size limits still apply.
- Admin sign-in does not change customer order ownership or storefront access. The public blog, catalog, consent-based activity recording, customer printing and ticket actions retain their own rules. The Instagram refresh job still requires its cron secret. Razorpay webhook and payment verification are unchanged.

## Route inventory

Each ordinary admin route below accepts Admin and Super Admin. The last row requires Super Admin. Merchant retrieval also requires its existing configuration, explicit confirmation and feature flag. Shipping, payment and order eligibility checks still apply.

| Pages                                                   | API routes and implemented methods                                                                                       | Required access |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------- |
| `/admin`                                                | `/api/admin/items` GET, POST, PATCH                                                                                      | Admin           |
| Same item dashboard                                     | `/api/admin/items/import`, `/api/admin/items/photos`, `/api/admin/items/photos/download`, `/api/admin/items/videos` POST | Admin           |
| `/admin/blogs`, `/admin/blogs/new`, `/admin/blogs/[id]` | `/api/admin/blogs` GET, POST, PATCH and `/api/admin/blogs/images` POST                                                   | Admin           |
| `/admin/contact-enquiries`                              | `/api/admin/contact-enquiries` GET                                                                                       | Admin           |
| `/admin/order-help`                                     | `/api/admin/order-help` GET and `/api/admin/order-help/[orderId]/[id]` PATCH                                             | Admin           |
| `/admin/orders`                                         | `/api/admin/orders` GET and `/api/admin/orders/[id]/printing-matter` GET, POST                                           | Admin           |
| Same orders dashboard                                   | `/api/admin/orders/[id]/shipping`, `/api/admin/orders/[id]/quick`, `/api/admin/orders/[id]/reconcile` POST               | Admin           |
| `/admin/orders/reconciliation`                          | `/api/admin/orders/reconciliation` GET                                                                                   | Admin           |
| `/admin/shopping-activity`                              | `/api/admin/shopping-activity` and `/api/admin/shopping-activity/[id]` GET                                               | Admin           |
| `/admin/channels/google-merchant`                       | `/api/admin/channels/google-merchant` GET and `/api/admin/channels/google-merchant/sync` POST                            | Admin           |
| `/admin/users`                                          | `/api/admin/users` GET, PATCH and `/api/admin/users/search` POST                                                         | Super Admin     |

There are 11 pages and 28 explicit API methods across 22 handlers. No existing admin PUT or DELETE was found. The framework handles unsupported methods without calling private data services.

## Data model and audit recovery

[20261221_admin_access.sql](../supabase/migrations/20261221_admin_access.sql) is a one-time transactional migration. It uses three tables with RLS enabled and no direct client or service-role table grants. Explicit service-only functions use a fixed empty search path. The privileged role can execute the five server RPCs. No application role may directly execute the trigger function.

| Database object                                                      | Responsibility                                                                                                                                                                                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `website_admin_members`                                              | Index of ordinary Admin IDs, maintained from Auth. It never authorizes a request. A known grant date starts when a customer is promoted.                                                                                                    |
| `website_admin_access_log`                                           | UUIDs, action, previous and requested role, timestamps and result. Only pending reservations can transition to a terminal state.                                                                                                            |
| `website_admin_limits` and `website_admin_allow`                     | Atomic fixed-minute windows per verified owner across server instances. Limits are 60 directory requests, 30 exact searches and 12 change requests per minute.                                                                              |
| `website_admin_find`                                                 | Exact normalized email lookup for non-anonymous website accounts, including email and Google. Returns one UUID. The app confirms the identity with Auth before showing a minimal preview.                                                   |
| `website_admin_directory`                                            | Combines the membership index and configured UUIDs with existing accounts. Returns accurate counts, 20 matching administrators and the most recent 20 dashboard operations. Only current email addresses are joined to history for display. |
| `website_admin_begin`, `website_admin_sync`, `website_admin_resolve` | Reserve a change, record its outcome atomically with Auth, and settle ambiguous responses.                                                                                                                                                  |

The server sends only the target UUID, confirmed email, action and server-derived actor and lists to the reservation function. The function reads the current Auth row, verifies the email, checks eligibility and prevents overlapping operations. A repeated completed change returns unchanged. Unverified or banned accounts cannot receive a grant. A stale confirmation is rejected.

A reservation must be durable before the application calls [Auth Admin updateUserById](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid). The patch contains only `role` and an opaque `bi_admin_operation` UUID. Supabase merges these keys into app metadata. The trigger checks the reservation, old role, identity, email confirmation for grants, deadline and unrelated metadata. It finalizes the log and updates the small membership index within the Auth transaction. A trigger failure rolls back the change. The opaque UUID can be seen by the affected account and confers no authority. The actor and log contents stay server-side.

If the Auth response fails, the resolver checks for a committed success and otherwise closes the pending reservation. The trigger rejects delayed writes against a closed reservation. If the resolver is unreachable or the process stops, opening the directory or starting a new change on that account after two minutes settles expired reservations. The temporary email and expected role are cleared on resolution. Refresh history and verify the actual staff list before retrying. The log covers requests that reach the reservation step. Configuration changes, direct Supabase changes and requests rejected before reservation are outside its scope.

### Deployment checks

1. Review grants and RLS on the actual project, especially existing ERP tables, storage policies and any functions or policies maintained outside this repository. Repository migrations have no authorization policy based on a stale JWT Admin role. Check external policies too. [Supabase documents JWT freshness and metadata](https://supabase.com/docs/guides/database/postgres/row-level-security). Keep browser roles out of staff data and writes.
2. Confirm **Confirm email** is enabled for password signup. Verify the website project URL, publishable key and secret belong to the same project. Confirm that the owner IDs reference real accounts there. Verify Google callback URLs for that environment.
3. On staging verify signup, metadata updates, normal login, the existing-session grant/revoke cycle, a failed or duplicate request and history. The Auth trigger requires a supported Supabase Auth schema, trigger privileges and an owner that can read Auth rows. Never disable the trigger while permitting changes.
4. Restrict or retire older admin deployments, aliases and previews still connected to the same database. Do not rely on a new release to revoke access through older server code. Ensure CDN rules preserve private responses. Review historical access separately if earlier public routes were deployed.
5. Test guest shopping, My Account orders, public blog posts, checkout and a Razorpay **test mode** order in staging. Do not use live buyers or make production payments for verification.

### Database rollback

Prefer leaving the additive migration in place with a secure build. To suspend the feature, block the management page and APIs, stop in-flight changes and wait for or resolve pending operations. A database owner can revoke execution of the five RPCs from `service_role` using the exact signatures at the end of the migration. Keep RLS and all table restrictions. If the trigger itself is interfering with Auth, the database owner can remove just that trigger while management is offline with `DROP TRIGGER IF EXISTS website_admin_sync ON auth.users`. This requires sufficient database privileges. No table, user or history deletion is needed.

To resume, restore the trigger declaration from the migration if removed, compare membership IDs against current `auth.users.raw_app_meta_data->>'role'`, and backfill missing Admin IDs with the migration's conflict-safe insert. Review dates for any roles changed while offline. Restore the five execute grants, test signup and a grant/revoke cycle in isolation, and only then reopen management. Owner access is recovered by correcting the Netlify UUID setting and deploying the secured build. Code rollback cannot reverse previous Auth writes.

## Local checks

The repository uses Node's test runner. Optional SQL tests accept paths to an isolated PGlite package. In PowerShell from the repository root, these commands enable all four suites without changing the application dependencies.

```powershell
$fixture = Join-Path $env:TEMP "beyond-admin-tests"
npm.cmd install --prefix $fixture --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3
$env:ADMIN_PGLITE_PATH = Join-Path $fixture "node_modules/@electric-sql/pglite"
$env:CHECKOUT_PGLITE_PATH = $env:ADMIN_PGLITE_PATH
$env:STOREFRONT_PGLITE_PATH = $env:ADMIN_PGLITE_PATH
$env:ENQUIRY_CHAT_PGLITE_PATH = $env:ADMIN_PGLITE_PATH
npm.cmd test
.\node_modules\.bin\tsc.cmd --noEmit --incremental false
npm.cmd run lint
npm.cmd run build
```

Use `http://localhost:3000` consistently for local browser tests. Next.js normalizes loopback IP addresses to `localhost` internally, so an Origin of `http://127.0.0.1:3000` can fail same-origin validation. Keep the browser and server on the same scheme, hostname and port.

Use test-only settings for the build. Next loads local environment files if present. The repository's existing build configuration skips type and lint validation during build, so run both independently. The SQL suite uses an in-memory Auth table and a simulated Admin API merge. Hosted Supabase configuration, real OAuth, Netlify behavior and payment providers require separate staging verification.

## File inventory

### Created

- `app/admin/users/page.tsx`
- `app/api/admin/users/route.ts`
- `app/api/admin/users/search/route.ts`
- `components/admin/AdminUsersDashboard.module.css`
- `components/admin/AdminUsersDashboard.tsx`
- `components/admin/AdminUsersLink.tsx`
- `components/admin/AdminWorkspace.tsx`
- `docs/ADMIN_ACCESS_SETUP.md`
- `lib/admin/page-access.tsx`
- `lib/admin/user-request.ts`
- `lib/admin/user-service.ts`
- `lib/admin/user-types.ts`
- `supabase/migrations/20261221_admin_access.sql`
- `tests/admin-access-sql.test.cjs`
- `tests/admin-access.test.cjs`
- `tests/admin-users-dashboard.test.cjs`
- `docs/ADMIN_ACCESS_TECHNICAL.md`

### Modified

- `.env.example`
- `README.md`
- `app/account/page.tsx`
- `app/admin/blogs/[id]/page.tsx`
- `app/admin/blogs/new/page.tsx`
- `app/admin/blogs/page.tsx`
- `app/admin/channels/google-merchant/page.tsx`
- `app/admin/contact-enquiries/page.tsx`
- `app/admin/layout.tsx`
- `app/admin/order-help/page.tsx`
- `app/admin/orders/page.tsx`
- `app/admin/orders/reconciliation/page.tsx`
- `app/admin/page.tsx`
- `app/admin/shopping-activity/page.tsx`
- `app/api/admin/blogs/images/route.ts`
- `app/api/admin/blogs/route.ts`
- `app/api/admin/channels/google-merchant/route.ts`
- `app/api/admin/channels/google-merchant/sync/route.ts`
- `app/api/admin/contact-enquiries/route.ts`
- `app/api/admin/items/import/route.ts`
- `app/api/admin/items/photos/download/route.ts`
- `app/api/admin/items/photos/route.ts`
- `app/api/admin/items/route.ts`
- `app/api/admin/items/videos/route.ts`
- `app/api/admin/order-help/[orderId]/[id]/route.ts`
- `app/api/admin/order-help/route.ts`
- `app/api/admin/orders/[id]/printing-matter/route.ts`
- `app/api/admin/orders/[id]/quick/route.ts`
- `app/api/admin/orders/[id]/reconcile/route.ts`
- `app/api/admin/orders/[id]/shipping/route.ts`
- `app/api/admin/orders/reconciliation/route.ts`
- `app/api/admin/orders/route.ts`
- `app/api/admin/shopping-activity/[id]/route.ts`
- `app/api/admin/shopping-activity/route.ts`
- `components/account/AccountShell.tsx`
- `components/admin/BlogAdminShell.tsx`
- `components/admin/ContactEnquiriesDashboard.tsx`
- `components/admin/GoogleMerchantDashboard.tsx`
- `components/admin/ItemDashboard.tsx`
- `components/admin/OrderHelpDashboard.tsx`
- `components/admin/OrderShippingDashboard.tsx`
- `components/admin/ShoppingActivityDashboard.tsx`
- `docs/ADMIN_ITEMS.md`
- `docs/BLOGS.md`
- `docs/SHIPPING.md`
- `docs/SHIPROCKET_QUICK.md`
- `docs/channel-management/GOOGLE_MERCHANT_SETUP.md`
- `lib/admin-auth.ts`
- `lib/admin/blog-request.ts`
- `lib/admin/blog-service.ts`
- `lib/admin/item-gallery.ts`
- `lib/admin/item-photo.ts`
- `lib/admin/item-service.ts`
- `lib/admin/item-upload.ts`
- `lib/admin/item-video.ts`
- `lib/auth.ts`
- `lib/channels/google-merchant/access.ts`
- `lib/channels/google-merchant/service.ts`
- `lib/contact-enquiries.ts`
- `lib/order-fulfillment.ts`
- `lib/order-help.ts`
- `lib/order-printing.ts`
- `lib/shopping-activity.ts`
- `lib/supabase/auth-server.ts`
- `lib/supabase/session.ts`
- `middleware.ts`
- `supabase/CONTACT_ENQUIRIES_SETUP.md`
- `supabase/ORDERS_SETUP.md`
- `supabase/ORDER_HELP_SETUP.md`
- `supabase/PRINTING_MATTER_SETUP.md`
- `supabase/SHOPPING_ACTIVITY_SETUP.md`
- `tests/channels/access.test.cjs`
- `tests/channels/local-workspace.test.cjs`
- `tests/checkout-attempts.test.cjs`
- `tests/design-consultation-server.test.cjs`
- `tests/shopping-activity-server.test.cjs`

### Removed

- `lib/channels/google-merchant/local-workspace.ts`
