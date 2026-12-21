# Connect Google Merchant and run the local Product Manager

The Product Manager page opens without administrator login in development and production. Without an authorized server session, it opens a file workspace: use **Open retrieval file**, edit browser-local drafts and import/export spreadsheets. Account data stored on the server and live retrieval remain protected. Read-only Google retrieval is also available through a local CLI. No Google product publishing is implemented. Existing website authentication remains unchanged.

## 1. Open the dashboard without login

Open `/admin/channels/google-merchant` on the running website. No mode setting or login is required to open the page and work with retrieval files. Anonymous requests receive an empty workspace with no server account data; the browser restores its last imported retrieval when no configured snapshot is available. Imported snapshots and drafts are stored separately in this browser/device. Keep the retrieval JSON and draft exports as portable backups.

To develop locally with synthetic sample products:

In PowerShell from the repository:

```powershell
$env:GOOGLE_MERCHANT_MODE = 'mock'
npm run dev -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000/admin/channels/google-merchant`. Synthetic mock data is available only in development, on a loopback host, with explicit mock mode and no Vercel deployment flags. The page itself opens without login in production too. No Supabase account or channel migration is needed for file or mock workspaces. Valid integration modes are `disabled`, `mock` and `live`; `enabled` is not a mode.

## 2. Owner's manual Google setup

1. Sign in to [Merchant Center](https://merchants.google.com), select the account containing the existing products and copy its numeric Merchant Center account ID from the account identity/switcher. Confirm the website is verified and claimed. Do not use an Ads ID, Cloud project number or payment Merchant ID. If there are subaccounts, select the actual product account. [Account setup](https://developers.google.com/merchant/api/guides/quickstart/create-merchant-account).
2. In [Google Cloud Console](https://console.cloud.google.com), create/select a dedicated project. Open **APIs & services → Library**, search **Merchant API**, and enable it (`merchantapi.googleapis.com`). Record the project ID. [Official project steps](https://developers.google.com/merchant/api/guides/quickstart/create-project).
3. In that project, open **APIs & services → Credentials → Create credentials → Service account**. Create the runtime identity. Open the account's **Keys → Add key → Create new key → JSON**. Save the downloaded key outside this repository; its `client_email` and `private_key` become the environment variables below. Cloud IAM project roles do not grant Merchant account access. [Service-account setup](https://developers.google.com/merchant/api/guides/authorization/access-your-account).
4. In Merchant Center, open **Settings → Access and services → People and access → Add person** and enter the service-account email. Use **Read-only** access for routine retrieval. This role applies to Merchant API as well as the UI. Registration in the next step separately requires Admin access. [Access roles](https://support.google.com/merchants/answer/12160472).
5. Complete the **one-time developer registration** for the same Cloud project. It requires a production Merchant account with a verified website and credentials belonging to a Merchant ADMIN. Use an admin user's OAuth client from that project, a separate registration identity, or temporarily give the existing service account Merchant Admin access. Follow Google's [registration instructions](https://developers.google.com/merchant/api/guides/quickstart/registration) to call `accounts/{ACCOUNT_ID}/developerRegistration:registerGcp` with a real human Google-account `developerEmail`. The developer contact must not be a service-account address. Confirm at least one human has the API developer communication role; that role alone does not grant API access. The default API Explorer/OAuth Playground credentials cannot register your project: use credentials belonging to your own Cloud project. Return a temporarily elevated runtime service account to Read-only after registration. Registration is a separate administrative action; the retrieval CLI does not perform it.
6. Provision the variables below in ignored `.env.local` or the current terminal. Keep keys out of chat, exports, source code and `NEXT_PUBLIC_*` variables. Merchant API uses OAuth, not an API key. Explicit authorization for the first retrieval is still required.

## 3. Server-only environment variables

```dotenv
GOOGLE_MERCHANT_MODE=live
GOOGLE_MERCHANT_ENABLE_RETRIEVAL=true
GOOGLE_MERCHANT_ACCOUNT_ID=YOUR_NUMERIC_ACCOUNT_ID
GOOGLE_MERCHANT_CLIENT_EMAIL=YOUR_SERVICE_ACCOUNT_EMAIL
GOOGLE_MERCHANT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_KEY\n-----END PRIVATE KEY-----\n"
```

The CLI reads existing `.env.local`/`.env` through Next's environment loader; current terminal values take precedence. These values are never sent to the browser. The adapter signs a service-account JWT and exchanges it for an in-memory token with scope `https://www.googleapis.com/auth/content`; the broad scope does not create product-write methods in this application. [OAuth details](https://developers.google.com/identity/protocols/oauth2/service-account).

No Supabase variables are needed by this CLI. The optional existing Phase 1 database path still uses `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, server-only `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`, and the existing trusted admin role/`ADMIN_USER_IDS`. Its data and retrieval operations remain protected; the file workspace works without login in every environment.

## 4. Retrieve real data after authorization

Run this only when the owner has authorized use of the supplied account credentials:

```powershell
$env:GOOGLE_MERCHANT_MODE = 'live'
$env:GOOGLE_MERCHANT_ENABLE_RETRIEVAL = 'true'
node scripts/merchant-retrieve.cjs --allow-live --output .merchant-local/account-snapshot.json
```

The explicit CLI opt-in and environment flag are both required. It reads account metadata, sources and all product pages using Merchant API v1 GET methods, then writes a complete local JSON snapshot. It performs **no database writes and no Google product modifications**. Existing output files are protected; add `--force` only to intentionally replace one. Output in `public/`, `app/` or Next build directories is rejected. Keep `.merchant-local/` private and uncommitted.

Optional exact local matching uses an operator-supplied identity file:

```json
[{"id":"EXISTING-ITEM-UUID","designNumber":"EXISTING-DESIGN-NUMBER","url":"https://www.beyondinvitation.co.in/products/existing-slug"}]
```

Pass `--identities .merchant-local/identities.json`. It must contain actual existing item identities; without it, products remain unmatched for review. Duplicate URL candidates remain ambiguous. The CLI never reads or changes website prices and never invents IDs.

Open the Product Manager on the local or production website and choose **Open retrieval file** to open this JSON locally. This loads an explicitly labeled live-data snapshot and remembers it in browser IndexedDB, separate from drafts; it does not connect the browser to Google or upload the file. **Refresh snapshot** preserves the imported retrieval. On page reload, a remembered snapshot remains available even if the server workspace request fails or stalls. Neither action retrieves newer Google data: open a newer CLI retrieval file to update it. If browser storage fails, the UI reports that the file must be reopened after refresh. To deliberately remove the saved retrieval, use **Forget imported snapshot** under the retrieval details and confirm; saved drafts remain. Review/edit drafts and exchange selected products through CSV/Excel. Changes remain drafts.

CLI bounds: 10,000 products, 100 data sources, 1,000 pages per collection, five-minute retrieval deadline and 50 MB output. Incomplete, repeated-token or duplicate-resource retrieval stops without publishing a snapshot. The original protected database-sync path retains its smaller 1,000-product/45-second limit. No scheduled sync is enabled.

## 5. Database validation and remaining checks

No new table is required for local draft management. The existing `20261128_channel_management.sql` was executed against an isolated in-memory **PGlite 0.6.1 / PostgreSQL 19 WASM** instance with stub `items`, `auth.users` and role definitions. Ten checks passed: schema/RLS/grants, unavailable versus empty, leases, idempotency, mid-publication rollback, account/duplicate rejection, missing reconciliation, deletion behavior and identity bounds.

Reproduce without changing app dependencies:

```powershell
$validationPath = Join-Path $env:TEMP 'beyond-merchant-pglite-validation'
npm install --prefix $validationPath --no-save --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.1
node scripts/check-merchant-migration.cjs (Join-Path $validationPath 'node_modules/@electric-sql/pglite')
```

This validates actual SQL in a local PostgreSQL engine; it does not verify deployed Supabase schema, real roles, PostgREST or simultaneous database connections. Review/test those in an approved staging environment before any production migration. No production migration, deployment or Google product publishing was performed.

On 28 November 2026, the owner authorized and completed one-time registration of Cloud project `beyond-invitation-508806` with Merchant account `5898273309`, using `Digi@khushionline.net` as the human developer contact. The subsequent read-only CLI retrieval completed at **2026-11-28T08:43:16.458Z (2:13 pm IST)** and saved **53 products and 1 data source** to `.merchant-local/account-snapshot.json`. No database writes occurred. The service account's temporary Merchant Admin access has **not yet been reduced**; returning it to Read-only remains an owner action.

Existing public catalogue reads supplied **814 published product identities**, saved to `.merchant-local/identities.json`. The mapper matched **all 53 Merchant products by exact product URL**, with zero unmatched or ambiguous results. Only snapshot mapping fields changed; all retrieved Google values and timestamps were preserved. The original retrieval remains in `.merchant-local/account-snapshot.before-identity-mapping.json`. A native browser check opened the real snapshot and confirmed it returned after refresh without another Google retrieval.

A later refresh report was investigated in the same `localhost:3000` origin and Chrome profile: the public API was healthy, but the browser snapshot store contained no saved import. The previous refresh-position control could clear that import; the investigation did not establish which action removed it. Refresh now preserves imported data, and forgetting is a separate explicit action. The existing JSON was reopened, and native checks verified that **Refresh snapshot**, ordinary browser reload and hard reload each retained all **53 products**. Startup now shows **Loading…** while the remembered snapshot is restored. Reopening the file is only needed if browser storage is later cleared or unavailable. Verification of this correction is recorded in the [test report](TEST_REPORT.md).

Common setup errors: `API_NOT_ENABLED` means enable Merchant API in the credential's Cloud project; `DEVELOPER_REGISTRATION_REQUIRED` means complete that project's registration; `AUTHENTICATION_FAILED` means review service-account authentication; `ACCESS_DENIED` means verify Merchant membership/account selection; `DAILY_QUOTA_EXCEEDED` means stop and wait for quota availability. The app never prints raw credential/provider responses. See [Google error handling](https://developers.google.com/merchant/api/guides/error-handling).
