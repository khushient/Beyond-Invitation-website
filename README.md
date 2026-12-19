# Beyond Invitation

Production e-commerce storefront for **Beyond Invitation / Bharat Agency Wedding Cards Pvt. Ltd.**, built for premium Indian wedding invitations, wedding cards, shagun envelopes, boxes, celebration stationery, and related products.

The storefront is built with **Next.js 15**, **React 19**, **TypeScript**, **Tailwind CSS**, **Razorpay**, **Supabase**, and **ERPNext**.

Supabase supplies the product catalogue and Selling prices through a public view shared with Samriddhi, along with authentication, wishlists and website orders. Razorpay handles payments. Legacy ERPNext integrations remain for contact leads and referral pricing; checkout no longer creates ERPNext Sales Orders or Payment Entries.

**Website order setup** requires the [website orders](supabase/migrations/20260916_website_orders.sql) and [checkout attempts](supabase/migrations/20261219_checkout_attempts.sql) migrations, a server-only Supabase key and the Razorpay webhook. Apply each migration once, in order. See [supabase/ORDERS_SETUP.md](supabase/ORDERS_SETUP.md).

**Storefront performance:** Stage 2 adds paginated collections, consolidated product queries and deferred media. Apply [supabase/migrations/20261012_storefront_products.sql](supabase/migrations/20261012_storefront_products.sql) to enable the optimized database path. See [supabase/STOREFRONT_PERFORMANCE.md](supabase/STOREFRONT_PERFORMANCE.md) for rollout and verification.

---

## Features

### Storefront

- Next.js App Router storefront
- Server-rendered and SEO-friendly product pages
- Live product catalogue from Supabase
- Product categories and collections
- Product search
- Product image galleries
- Product video support
- Website-specific product titles and descriptions
- Related products
- Cart persisted in `localStorage`
- Responsive navigation and layouts
- Wedding card and wedding box editorial pages
- About, contact, visit-us, and policy pages
- Instagram reels integration
- Sitemap and robots metadata
- Open Graph and structured SEO support

### Currency display

The storefront detects a visitor's country from the hosting edge's `x-vercel-ip-country`, `cf-ipcountry` or `cloudfront-viewer-country` header, with browser region/time-zone detection as a fallback. The currency selector lets visitors override detection and remembers their choice on the device. Enable country headers on the hosting/CDN service for IP-based country detection; local development uses the browser fallback.

Display conversions use the [ExchangeRate-API open endpoint](https://www.exchangerate-api.com/docs/free), which requires no API key and updates daily. The server caches the upstream INR rates for 12 hours, while `/api/currency` responses are private and never cached across visitors. The storefront includes the required rate-provider attribution. Responses with invalid rates or data older than three days are rejected; if rates cannot be loaded, prices safely remain in INR.

Catalogue prices, filtering boundaries, saved carts, shipping quotes and Razorpay charges remain in INR. Other currencies are display estimates; checkout identifies the exact INR amount that will be charged. No visitor IP address or other visitor details are sent to the exchange-rate service.

### Authentication and guest shopping

Supabase Auth supports Google sign-in and email/password registration, email password-reset links, optional profile names and sign-out. Registration asks only for email and password. Phone authentication is removed. See [supabase/AUTH_SETUP.md](supabase/AUTH_SETUP.md) for email confirmation, delivery and callback settings. Password changes require an authenticated session.

`/account` requires a server-verified Supabase user. Browsing, wishlist and checkout remain accessible to guests. The cart and guest wishlist save selections on this device; signed-in wishlists sync to the account through Supabase. `/my-orders` and `/reseller` continue to provide contact options.

The account page shows recent orders from `website_orders`, saved designs from `wishlist_items`, cart counts, profile details and password settings. Orders and saved designs render empty until their corresponding migrations are applied; account reads use the signed-in user's session and row-level security. Pending checkouts older than 24 hours are hidden.

Payment verification and the Razorpay webhook continue to require valid payment signatures.

### ERPNext integration

Legacy ERPNext integrations still used outside order storage:

- Contact leads
- Referral pricing

Website orders and payments use Supabase through `lib/website-orders.ts`. The unused legacy ERPNext customer, Sales Order and Payment Entry helpers have been removed. ERPNext order environment variables in the legacy examples below no longer configure checkout.

### Wishlist

Signed-in wishlists are stored in Supabase `public.wishlist_items`, protected by per-user row-level security. Guest selections remain in localStorage and merge into the account after sign-in. Product details and current prices are loaded through `POST /api/wishlist/products`. Apply the new table migration before deploying; see [supabase/WISHLIST_SETUP.md](supabase/WISHLIST_SETUP.md).

### Order help

`/my-orders` provides a contact link for order enquiries. Customer order history is not publicly accessible.

### Printing matter uploads

After payment, customers can optionally upload printing matter from the confirmation page or a paid order in My Account. Guest customers can save a private order and upload link. PDF, DOCX, JPG and PNG files are supported, up to 20 MB each and ten files per order, with optional instructions. Printing files can be viewed and downloaded from the selected order in `/admin/orders` without signing in, matching the existing admin order dashboard. Storage uses a private bucket and short-lived download URLs; customer upload access requires account ownership or the receipt link. Uploading is not final print approval.

Apply the database and private Storage bucket migration before deploying this feature. See [Printing matter setup](supabase/PRINTING_MATTER_SETUP.md).

### Reseller / referral pricing

The application includes a reseller system backed by the ERPNext doctype:

```text
Website Reseller
```

Each reseller can have:

- Reseller code
- Business/reseller name
- Email
- Phone
- Margin percentage
- Active status

Referral URLs use:

```text
?via=CODE
```

The active referral code is associated with the cookie:

```text
bi_pref
```

The reseller margin is applied to storefront pricing using the same centralized pricing logic.

The default referral-cookie lifetime is:

```text
30 days
```

---

# Tech Stack

| Technology           | Purpose                                                 |
| -------------------- | ------------------------------------------------------- |
| Next.js 15           | Application framework                                   |
| React 19             | UI                                                      |
| TypeScript           | Type safety                                             |
| Tailwind CSS 3       | Styling                                                 |
| Supabase Postgres    | Product catalogue, account wishlists and website orders |
| ERPNext / Frappe     | Legacy referral and contact integrations                |
| Razorpay             | Payments                                                |
| GSAP                 | Animations                                              |
| Lucide React         | Icons                                                   |
| isomorphic-dompurify | HTML sanitization                                       |
| Instagram Graph API  | Instagram reel content                                  |
| Netlify              | Current deployment platform with the Next.js adapter     |

---

# Project Structure

```text
beyond-invitation/
├── app/
│   ├── about/
│   ├── account/
│   ├── api/
│   │   ├── contact-lead/
│   │   ├── instagram-reels/
│   │   ├── locations/
│   │   ├── razorpay/
│   │   │   ├── order/
│   │   │   ├── verify/
│   │   │   └── webhook/
│   │   ├── refresh-instagram-token/
│   │   ├── reseller/
│   │   ├── search/
│   │   └── wishlist/
│   ├── cart/
│   ├── checkout/
│   ├── collections/
│   │   └── [category]/
│   ├── contact/
│   ├── catalog/
│   ├── my-orders/
│   ├── privacy-policy/
│   ├── products/
│   │   └── [slug]/
│   ├── refund-policy/
│   ├── reseller/
│   ├── search/
│   ├── shipping-policy/
│   ├── terms-and-conditions/
│   ├── visit-us/
│   ├── wedding-boxes/
│   ├── wedding-cards/
│   ├── wishlist/
│   ├── globals.css
│   ├── layout.tsx
│   ├── not-found.tsx
│   ├── page.tsx
│   ├── robots.ts
│   └── sitemap.ts
│
├── components/
│   └── Reusable storefront and UI components
│
├── data/
│   ├── categories.json
│   └── products.json
│
├── lib/
│   ├── checkout.ts
│   ├── wishlist.ts
│   ├── catalog.ts
│   ├── supabase/server.ts
│   ├── website-orders.ts
│   ├── product-quantity.ts
│   ├── products.ts
│   ├── razorpay.ts
│   ├── reseller.ts
│   ├── seo.ts
│   └── site-config.ts
│
├── public/
├── types/
├── middleware.ts
├── next.config.js
├── package.json
├── tailwind.config.ts
├── tsconfig.json
└── README.md
```

---

# Requirements

Recommended:

```text
Node.js 22+ (required by the Google GenAI SDK)
npm
```

Install dependencies with:

```bash
npm install
```

---

# Local Development

Clone the repository:

```bash
git clone https://github.com/JasonDebnath001/beyond-invitation.git
cd beyond-invitation
```

Install dependencies:

```bash
npm install
```

Create:

```text
.env.local
```

Add the required environment variables described below.

Start the development server:

```bash
npm run dev
```

Then open:

```text
http://localhost:3000
```

---

# Available Scripts

```bash
npm run dev
```

Starts the Next.js development server.

```bash
npm run build
```

Creates a production build.

```bash
npm run start
```

Starts the production Next.js server.

```bash
npm run lint
```

Runs the configured Next.js lint command.

---

# Environment Variables

## Example `.env.local`

Do **not** commit this file.

```env
# --------------------------------------------------
# Site
# --------------------------------------------------

NEXT_PUBLIC_SITE_URL=http://localhost:3000

# Preserved legacy Gemini assistant; the Make widget uses docs/ENQUIRY_CHAT_SETUP.md
# Server-only Gemini credentials
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
NEXT_PUBLIC_CHATBOT_ENABLED=true
CHATBOT_DAILY_LIMIT=800


# --------------------------------------------------
# ERPNext - orders, customers, reseller and contact records
# --------------------------------------------------

ERPNEXT_URL=https://your-erpnext-domain.com
ERPNEXT_API_KEY=
ERPNEXT_API_SECRET=


# --------------------------------------------------
# Supabase product catalogue
# --------------------------------------------------

NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key


# --------------------------------------------------
# ERPNext reseller system
# --------------------------------------------------

ERPNEXT_RESELLER_DOCTYPE=Website Reseller
RESELLER_MAX_MARGIN_PERCENT=100


# --------------------------------------------------
# ERPNext Sales Orders / Razorpay metadata
# --------------------------------------------------

ERPNEXT_DEFAULT_CUSTOMER=

ERPNEXT_RZP_ORDER_FIELD=custom_razorpay_order_id
ERPNEXT_RZP_PAYMENT_FIELD=custom_razorpay_payment_id
ERPNEXT_PAYMENT_STATUS_FIELD=custom_payment_status

ERPNEXT_RESELLER_CODE_FIELD=custom_reseller_code
ERPNEXT_RESELLER_COMMISSION_FIELD=custom_reseller_commission


# --------------------------------------------------
# ERPNext customer creation
# --------------------------------------------------

ERPNEXT_AUTO_CREATE_CUSTOMER=false
ERPNEXT_CUSTOMER_GROUP=Individual
ERPNEXT_TERRITORY=All Territories
ERPNEXT_CUSTOMER_EMAIL_FIELD=custom_email


# --------------------------------------------------
# Optional ERPNext Payment Entry
# --------------------------------------------------

ERPNEXT_CREATE_PAYMENT_ENTRY=false
ERPNEXT_COMPANY=
ERPNEXT_PAID_TO_ACCOUNT=
ERPNEXT_MODE_OF_PAYMENT=Wire Transfer


# --------------------------------------------------
# Razorpay
# --------------------------------------------------

NEXT_PUBLIC_RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=


# --------------------------------------------------
# Instagram
# --------------------------------------------------

INSTAGRAM_USER_ID=
INSTAGRAM_ACCESS_TOKEN=

# Protects the Instagram token refresh route
CRON_SECRET=
```

---

# ERPNext Authentication

ERPNext REST requests use API token authentication.

The application sends:

```http
Authorization: token API_KEY:API_SECRET
```

The following variables must therefore contain a matching API credential pair:

```env
ERPNEXT_API_KEY=
ERPNEXT_API_SECRET=
```

The API user must have permission to read or write the ERPNext doctypes used by the application.

Never expose the ERPNext API key or API secret to client-side code.

---

# Product catalogue (Supabase)

The item dashboard is at `/admin`, with live item details and CSV/XLSX preview-and-import by design number. It supports the supplied 52-column item template, creates missing designs and supported references, updates changed fields, and preserves blank fields. Authentication is deliberately deferred; the route is unlinked and noindex, but anyone with its URL can access it. See [Item dashboard setup and import rules](docs/ADMIN_ITEMS.md).

To add a video to a specific item, open **Edit → Product video**, choose **Add video** (or **Replace video**) and select an MP4/WebM file up to 50 MB, then **Save changes**. You can also paste a YouTube or public video link. The editor previews selected files and shows upload progress; failed uploads can be retried without uploading completed media again. The same controls are available when adding a product. Videos appear after photos on the product page and remain excluded from category PDFs.

`lib/catalog.ts` reads public product details from `public.v_web_products` using the public anon/publishable key. `lib/catalog-pricing.ts` replaces the view's legacy price calculations with **Actual Price = `price_list_transaction_items.website_price`** and **Showcase Price = `price_list_transaction_items.rate`**, taken from the same eligible Selling row. The server-only lookup is restricted to products already present in the view and still active and website-visible. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and the existing server-only `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) in `.env.local` and your deployment environment. Keep service-role and secret keys exclusively on the server.

The Hindu collection uses the exact **Item Category** `Hindu Wedding Card`. The Muslim and Christian collections both use Item Category exactly `Wedding Card`. Their canonical routes are `/collections/wedding-card-hindu`, `/collections/wedding-card-muslim`, and `/collections/wedding-card-christian`; matching root paths without `/collections` redirect there. These collections filter by Item Category independently of Subject. All three use the same layout, product tiles, sorting, price filters and mobile filter panel as `/wedding-cards`. The Categories filter on the main page offers All, Hindu Wedding Card, Muslim Wedding Card and Christian Wedding Card using the same Item Category rules. All retains the wider wedding catalogue and includes both assigned categories; Muslim and Christian share the same products. The Hindu, Muslim and Christian pages show only price filters on desktop and mobile; category choices appear only on `/wedding-cards`. Because the public view does not expose Item Category, `lib/catalog-item-category.ts` uses the existing server-only Supabase key for a narrow lookup of active, website-visible item IDs and category names. It then loads only products present in the public view. These wedding pages require the same `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) configured for the dashboard and checkout; the key is never passed to the browser. Category membership caches for 60 seconds and refreshes when an admin import invalidates the catalogue cache.

Product titles use **Web Title** (`items.web_title`) through `lib/catalog-titles.ts`, with a server-only lookup restricted to product IDs from the public catalogue. Blank Web Titles fall back to the view's name (`items.print_name`, then `items.name`). Description-row titles are no longer used. Listings, collections, product details, search, wishlist and checkout share this title mapping; the existing design-number suffix remains in the storefront.

The SQL contract is in `supabase/migrations/20260914_web_catalog.sql`. It intentionally uses the database owner's privileges to bypass ERP user RLS for this restricted public view. Base-table policies are unchanged. Lists, details, search and sitemap use this view; data is cached for 60 seconds, and reseller margins are applied afterwards for each visitor.

To make an item appear on the site in Samriddhi:

1. Keep the item active and tick **Show on Website**.
2. Set **Item Category** to `Hindu Wedding Card` for the Hindu collection or `Wedding Card` for the Muslim and Christian collections. Set **Subject** separately for Subject-based collections. For `/collections/shagun-envelopes`, select **Shagun Envelopes** under **Item Category (Web)** and add a primary or gallery photo. The collection checks `items.web_category_ids` for the matching subject ID. Ordinary **Item Category** and **Subject** can both be blank for these envelopes.
3. Set **Website Price** (`website_price`) and **Rate** (`rate`) on an active or draft **Selling** price row. Draft prices appear on the storefront and are used at checkout without submission. Draft rows inherit their price list and Selling type from their active Draft transaction. Purchase, cancelled, closed, inactive and expired records are excluded. Within each price list, the latest effective date wins, then the latest saved revision (including changes to the draft transaction). An explicit item website price list has first priority among lists, then a populated `website_price`, then **Standard Sales List** (`PL0001`). The effective date remains a ranking, not a start-date filter. Every selected row must reference an existing price list.

The showcase price is crossed out only when it exceeds actual; checkout uses actual. In `/admin`, **Legacy item prices** and **Import prices** still maintain `items.sale_price` and `items.mrp` for compatibility, but these values do not affect storefront or checkout prices. Change Website Price and Rate in the Selling price list to update customer prices. See [price import rules](docs/ADMIN_ITEMS.md#set-product-prices).

The mapping is strict: there is no fallback to item prices, Rate, or rate minus discount when Website Price is missing. Unpriced items remain visible as **Price on request**, link to `/contact?product=<slug>`, and cannot be checked out. Listings, category collections, product details, search, wishlist and checkout use the same Selling price mapping. Checkout resolves prices again on the server before applying the unchanged reseller margin. No database migration or bulk rewrite of stored prices is required; the public view's existing SQL calculations remain unchanged and are replaced in the application's server data layer.

Product URLs retain the design number (`items.name`), such as `/products/535093`. Supplier/year item groups are searchable metadata only. Brand metadata comes from `BRAND_NAME` in `lib/site-config.ts`.

Browse products at `/catalog`. Existing category definitions remain in `data/categories.json`. The Shagun Envelopes collection uses the web category described above. Its filters and pagination share one cached list of matching products.

---

# Product Quantity Rules

Quantity rules are centralized in:

```text
lib/product-quantity.ts
```

Current minimum order quantity:

```text
50
```

Default quantity increment:

```text
25
```

For Shagun/Sagun Envelope products:

```text
50
```

Quantity rules retain the existing Subject-based behavior, with legacy cart fallbacks. Wedding boxes start at 25 in steps of 25; Shagun envelopes start at 50 in steps of 50; other items start at 50 in steps of 25. The catalogue also carries Samriddhi minimum and multiple fields for future quantity-rule changes.

---

# Product Images and Videos

In `/admin`, use **Download a category catalogue** to choose a category and download a PDF containing each card's print name (or design number when no print name is set), design number, and up to four main/gallery photos. Videos are excluded before choosing the first four unique photos. **Only cards with photos** is on by default: cards without either a main photo or gallery photo are skipped, and the download confirmation reports how many were skipped. Turn it off to include those cards. The export covers the selected category for the selected company, regardless of library search or pagination. Website collections include active, website-visible cards; item categories also include hidden and disabled items. Christian and Muslim collections follow the site's existing shared `Wedding Card` mapping and both use **Wedding Cards** as their PDF title.

PDFs are generated in the browser on demand, with one page per card and at most four photos. Progress updates are throttled to 400 ms, with browser yields every ten pages. An eight-request pool prefetches six cards ahead, downloads and embeds each unique photo URL once, and stops queued work on cancellation. Repeated text layouts and Unicode text images are cached within each export, and saving uses `useObjectStreams: false`. Gallery reads use parallel chunks of 200 items. Missing or inaccessible photos are marked in the PDF and reported after download; remote image hosts must permit cross-origin image access (as Supabase public storage does).

Public Supabase photos use `render/image/public/` with `width=1000&quality=72`, falling back to the original URL if transformation fails. These requests count toward the project's [Supabase image transformation usage](https://supabase.com/docs/guides/storage/serving/image-transformations); existing uploads and `thumb_url` values are unchanged. Modern browsers fetch and decode images with `createImageBitmap`, then encode JPEG bytes asynchronously with `OffscreenCanvas.convertToBlob`. Browsers without those APIs use `Image` and `canvas.toBlob` as a compatibility path, also passing raw bytes to the PDF library.

Images from `items.image_url` and non-deleted `item_images` are combined, with duplicates and empty references removed. The storefront sorts photos numerically by the trailing filename number (`1234_1.png`, `1234_2.png`, …, `1234_10.png`); the first photo becomes the main product image in galleries and product cards. Photos without a numbered suffix follow numbered photos in their original order. Absolute URLs point to Supabase's public `item_images` storage bucket. Videos come from `items.video_url` and follow the images in the gallery.

Run `npm test` for catalogue mapping, caching, checkout price protection, and the retained legacy gallery tests.

---

# Cart

Cart state is managed on the client and persisted using:

```text
localStorage
```

Cart contents contain product identity and quantity information.

The browser's stored price must not be treated as authoritative during payment creation.

---

# Checkout Architecture

Checkout uses Supabase for persistent website orders and Razorpay for payments. Before deploying, follow [supabase/ORDERS_SETUP.md](supabase/ORDERS_SETUP.md) to create the new table, configure the server-only Supabase key and enable the Razorpay webhook.

1. The browser sends a random `checkoutAttemptId` to `POST /api/razorpay/order`. The server validates the customer, resolves catalogue prices and refreshes shipping.
2. The server claims one pending website order per attempt. A matching retry reuses the saved order and private links. A conflicting request, paid order or expired checkout cannot reopen it.
3. The website order UUID is the Razorpay receipt. The server saves the gateway ID before returning checkout details and checks Razorpay before retrying.
4. POST /api/razorpay/verify validates the checkout signature and fetches the payment from Razorpay. Only a captured payment matching the stored order, amount and currency can mark it paid.
5. POST /api/razorpay/webhook independently verifies the raw-body signature and reconciles payment.captured and order.paid events through the same database function.

The payment update locks the stored row and is safe to repeat. A temporary confirmation failure shows a pending message with the payment reference instead of claiming the order is confirmed. Webhook failures return a non-2xx response so delivery can be retried.

Staff can open **Orders → Payment reconciliation** at `/admin/orders/reconciliation` to compare pending, expired, unlinked and paid orders with Razorpay. See [retry and reconciliation procedures](supabase/ORDERS_SETUP.md#checkout-retries-and-expiry).

## Payment environment

```env
SUPABASE_SECRET_KEY=
# Alternatively: SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
```

Use the existing NEXT*PUBLIC_SUPABASE_URL and public Auth key for catalogue/account access. The additional secret key is for server-only order writes; never prefix it with NEXT_PUBLIC*. Configure payment.captured and order.paid on the public HTTPS /api/razorpay/webhook URL, using the same webhook secret in Razorpay and the hosting environment.

The legacy ERPNext customer, Sales Order and Payment Entry environment variables shown elsewhere in this README are not used by the new order/payment storage flow.

## Google Customer Reviews

Verified live order confirmations display the Google Customer Reviews survey opt-in for merchant **5898273309**, with the saved order ID, email, delivery country and an estimated delivery date **21 calendar days after payment**. See [setup and verification](docs/GOOGLE_CUSTOMER_REVIEWS.md) for eligibility, privacy disclosures and deployment checks.

---

# Wishlist Integration

`components/WishlistProvider.tsx` shares saved state between product hearts, navigation counts and the wishlist page. Guests persist slugs under `beyond-invitation-wishlist-v1`; signed-in users load and mutate their Supabase wishlist through the authenticated `/api/wishlist` endpoint. Guest items merge on sign-in, changes refresh across tabs and on window focus, and failed saves roll back with an error message. When browser storage is unavailable, guest selections last for the current visit.

`POST /api/wishlist/products` accepts `{ "slugs": ["313082"] }` and returns `{ "products": [...] }` from the current Supabase catalogue, including applicable referral prices. Unavailable products can be removed from the saved list. `/api/wishlist` now uses Supabase Auth and RLS rather than ERPNext. Apply [supabase/migrations/20260916_wishlist.sql](supabase/migrations/20260916_wishlist.sql) to create its table and policies; setup and verification are in [supabase/WISHLIST_SETUP.md](supabase/WISHLIST_SETUP.md).

---

# Reseller Integration

Default doctype:

```env
ERPNEXT_RESELLER_DOCTYPE=Website Reseller
```

Expected fields include:

```text
reseller_code
reseller_name
email
phone
margin_percent
active
```

Online reseller registration and profile editing are unavailable while authentication is disabled. `GET`, `POST` and `PATCH /api/reseller` return HTTP 410 without reading or changing reseller records. Contact the team to manage an existing reseller arrangement.

Referral links use:

```text
https://www.beyondinvitation.co.in/?via=RESELLERCODE
```

The default maximum configurable margin is:

```env
RESELLER_MAX_MARGIN_PERCENT=100
```

---

# Contact Leads

The contact form saves enquiries in Supabase through:

```text
POST /api/contact-lead
```

Review every submitted field in **Admin → Contact enquiries** at
`/admin/contact-enquiries`, with search and pagination. No sign-in is required for
the page or its API, so anyone with either URL can read the submitted details. Apply the migration in
[Contact enquiries setup](supabase/CONTACT_ENQUIRIES_SETUP.md) before using this feature.
Submissions are saved independently of the optional ERPNext integration; when ERP
credentials are configured, new enquiries are also forwarded to the CRM. Older
ERP-only enquiries are not automatically imported into the website inbox.

---

# Google Analytics and Google Ads tracking

The storefront loads Google container `GTM-PM7X2BZK`, which is connected to
`AW-18574685891`, and configures Google Analytics 4 measurement ID
`G-X379LZMKP7` through the same runtime. The purchase conversion destination is
`AW-18574685891/4scPCKSbrrsdEMPtjJlF`; the Submit lead form destination is
`AW-18574685891/39GSCNLBy7wdEMPtjJlF`. Configuration is in `lib/google-tracking.ts`;
no extra environment variables or second Google loader are required.

The shared root layout renders `GoogleTagHead`, which puts the Google bootstrap
immediately after the opening `<head>` in the initial HTML. It establishes denied
consent and sanitized URLs before loading the existing Google runtime, without
waiting for React hydration. The client tracker reuses that initialization and
loader; it still handles consent changes, page views, and conversions. The
bootstrap remains inactive on admin routes. `GoogleTagHead` writes its trusted
inline HTML only on the server; the browser leaves head contents to React so
navigation cannot erase Next.js metadata or load the tag again.

Analytics sends a `page_view` after optional-cookie acceptance and on storefront
route changes, including client navigation. Repeated renders and purchase checks
do not repeat the same view. Admin routes are excluded. Page and referring URLs
are sanitized before measurement; client navigation uses the previous measured
page as its referrer. Automatic initial page views are disabled in code. Keep
**Enhanced measurement > Page views > Page changes based on browser history
events** disabled for this GA4 stream, because the application sends those views.
The published stream had no automatic GA4 history page-view listener when checked.

Purchase measurement runs only on `/checkout/success` after `/api/orders/receipt`
returns the matching, authorized order with `paymentStatus: "paid"` and
`testMode: false`. The conversion sends the stored order total (including shipping)
in INR and the order UUID as `transaction_id`. Pending payments can convert after
their receipt updates to paid. The success URL or Razorpay callback alone cannot
trigger a conversion.

Submit lead form measurement runs only after the enquiry form receives a successful
HTTP response with `success: true` from `/api/contact-lead`. It sends the supplied
fixed value of `1.0` in `INR`, using the existing Google tag. Page loads, validation
errors, failed requests, and honeypot submissions do not trigger this conversion.
The submit guard prevents repeated clicks from sending duplicate requests; another
successfully submitted enquiry can send a new conversion. The event is called from
the successful submission handler, so rerendering the success message does not
send it again. Cookie acceptance is not required to queue a conversion. If the
tracker cannot queue the event, the confirmed enquiry remains pending in memory
while its success screen is open. A later consent change retries that pending
event; a successful queue, resetting the form, or leaving it clears the pending
state. No submitted form fields are included in the event.

The cookie banner offers optional Google cookies and visit analytics or essential
cookies only. The shared Google tag loads before a choice so that Google Ads can
receive limited cookieless conversion and consent signals even when optional
cookies are declined or no choice has been made. Consent Mode defaults
`ad_storage`, `analytics_storage`, `ad_user_data`, and `ad_personalization` to
`denied`. Acceptance grants only advertising and analytics storage; Analytics
page views and optional Google cookies require that acceptance. Advertising user
data and personalization stay denied, and enhanced conversions and remarketing
are disabled. An earlier version's essential-cookie acceptance is not treated as
advertising consent. Visitors can change their choice
using **Cookie preferences** in the footer. Both choices are saved for one year
in a cookie and an expiring local-storage backup in the same browser. The backup
keeps repeat visits from prompting again when the preference cookie is unavailable;
ordinary visits do not renew its expiry. A valid cookie takes precedence over the
backup. The custom conversion events contain no submitted customer name, email,
phone, address, or notes. Purchases retain the order UUID, amount, and currency;
leads retain the fixed INR 1 value. Google still receives ordinary request metadata,
including IP address, browser information, request time, and page information.
Cookieless measurement does not mean no data is sent. Tracking URLs exclude private
order capabilities and query fields. Standard advertising attribution parameters
are retained only after optional-cookie acceptance; denied consent also enables
Google Ads data redaction and disables URL passthrough.

The browser queues each order once in memory. After optional-cookie acceptance it
also remembers processed conversions in session storage; otherwise measurement
does not read or write that storage. The stable transaction ID also lets Google
deduplicate repeat visits when browser storage is unavailable. Browser blocking,
tag loading failures, or leaving
before a payment is confirmed can prevent client-side measurement; this is not a
server-to-server conversion integration.

Verification:

- `node scripts/check-google-tag-head.cjs` verifies placement and execution in the
  production HTML after `npm run build`. Pass full page URLs to check dynamically
  rendered routes too. It executes only the bootstrap, without contacting Google.
- `node --test tests/google-tag-head.test.cjs` verifies head placement, hydration,
  and metadata preservation during navigation.
- `node --test tests/google-tracking.test.cjs tests/enquiry-form.test.cjs tests/payment-result-tracking.test.cjs`
- `node scripts/check-google-tag.cjs` checks the currently published Google runtime
  for Analytics views, Ads purchases, and lead submissions with all measurement
  requests intercepted, so it cannot send test visits or conversions.
- After deployment, accept optional cookies and visit a few storefront pages.
  Check `page_view` events in Google Analytics **Reports > Realtime** for
  `G-X379LZMKP7`. The supplied screenshot labels this stream **ExpenseFlow Pro Web**;
  this setup uses its measurement ID exactly as supplied.
- After deployment, connect Google Tag Assistant to the live checkout and complete
  a genuine live purchase. Confirm one conversion
  with label `4scPCKSbrrsdEMPtjJlF`, the actual INR total, and the order UUID.
  Test-mode payments intentionally do not fire the production conversion.
- After deployment, use Google Tag Assistant with a genuine enquiry. Confirm one
  conversion with label `39GSCNLBy7wdEMPtjJlF`, value
  `1.0`, and currency `INR` after the success message. Do not add a second GTM trigger
  for the same lead destination.
- Check the no-choice and **Essential only** states: purchase and enquiry events
  should still queue as cookieless Ads conversions with all four consent settings
  denied. Confirm that no optional Google cookies or Analytics page views appear.
  Then accept optional cookies and confirm advertising and analytics storage are
  granted and Analytics page views begin, without repeating earlier conversions.
- In Google Ads, keep the purchase action in the **Purchase** category and use transaction
  values and **Every** counting. The existing automatic `/wedding-cards` page-view
  action is configured remotely in Google, not by this code. To optimize campaigns
  for purchases only, exclude that page-view action from bidding goals or mark it
  Secondary. Do not add another GTM purchase trigger for the same destination.

References: [Google's conversion setup](https://support.google.com/google-ads/answer/16560108),
[transaction IDs](https://support.google.com/google-ads/answer/6386790), and
[Consent Mode](https://developers.google.com/tag-platform/security/concepts/consent-mode).
Analytics setup follows Google's [destination configuration](https://developers.google.com/tag-platform/gtagjs/configure)
and [manual page-view guidance](https://developers.google.com/analytics/devguides/collection/ga4/views).

---

# Instagram Integration

Instagram reel support uses the Instagram Graph API.

Required variables:

```env
INSTAGRAM_USER_ID=
INSTAGRAM_ACCESS_TOKEN=
```

The Instagram user ID must be the numeric account ID expected by the API, not the Instagram username/handle.

Reels can be requested through:

```text
GET /api/instagram-reels
```

Only suitable video posts are returned to the storefront.

---

# Instagram Token Refresh

A protected token-refresh endpoint exists at:

```text
GET /api/refresh-instagram-token
```

It requires:

```env
CRON_SECRET=
```

and expects:

```http
Authorization: Bearer YOUR_CRON_SECRET
```

The returned Instagram token still needs to be saved back into the deployment environment as:

```env
INSTAGRAM_ACCESS_TOKEN=
```

---

# SEO

SEO utilities are located in:

```text
lib/seo.ts
lib/site-config.ts
```

The application includes:

- Global metadata
- Page-specific metadata
- Product metadata
- Canonical site URL handling
- Open Graph metadata
- Twitter metadata
- `robots.ts`
- `sitemap.ts`
- Structured product/site information

Production site URL:

```text
https://www.beyondinvitation.co.in
```

To override the site URL:

```env
NEXT_PUBLIC_SITE_URL=https://your-domain.com
```

---

# API Routes

The storefront product enquiry widget uses the existing Make AI Agent through
`POST /api/enquiry/chat`. It is **disabled by default** and controlled by the
server-only `ENQUIRY_CHAT_ENABLED` flag. It uses signed session cookies, durable
Supabase limits and expiring locks, and keeps Make credentials on the server.
See [Netlify chat setup and testing](docs/ENQUIRY_CHAT_SETUP.md) for environment
variables, the required migration, request limits, and preview rollout. The
existing `/api/enquiry/catalogue` contract is unchanged.

### Preserved legacy Gemini implementation

The legacy Gemini widget is no longer mounted by the storefront. Its source and
`POST /api/chat` remain available for existing work; the settings and behavior
below describe that implementation only. Its API checks
`NEXT_PUBLIC_CHATBOT_ENABLED` and returns 404 when disabled. `GEMINI_API_KEY` and
`GEMINI_MODEL` are server-only. These variables do not enable the Make widget.

`POST /api/chat` accepts only recent text messages and a public page path. It retains the last eight messages, validates the latest user message at 1–500 characters, strips markup, and removes query/hash/private path context. It never adds customer identity, cookies, IP addresses or auth details to Gemini requests. Conversation display state lives in the browser's `sessionStorage`; there are no database writes or server chat logs. Only fixed diagnostics, provider error status, and catalogue size are logged.

Business facts live in `data/chatbot-knowledge.ts`. The showroom address is shared through `BUSINESS_ADDRESS_TEXT` in `lib/site-config.ts`, derived from the same `BUSINESS_ADDRESS` used for structured data. Missing facts are explicitly marked `NOT PROVIDED`. Catalogue reads go through `lib/products.ts`, using the same visitor pricing as storefront listings; model-returned slugs are checked against that catalogue before real card data is returned. The text context caches for 60 seconds. Above 25,000 estimated tokens, it sends the subject header and up to 60 search results instead of the full list.

Each admitted message makes one Gemini `generateContent` call: JSON schema output, 600 maximum output tokens, minimum thinking, a 15-second timeout, retries and automatic continuation disabled. Temperature is requested at 0.3; newer models may ignore sampling overrides according to Google's current model documentation. Provider request storage is disabled. Failures return HTTP 200 with the fixed WhatsApp/showroom fallback; malformed customer requests return 400 with a short validation message.

Legacy in-memory rate limits are eight messages per rolling minute and 40 per UTC day per IP, plus `CHATBOT_DAILY_LIMIT` per UTC day globally (default 800). These are **per running process**. In a serverless deployment, counters reset on cold starts and are not shared across instances, so this is not a durable project-wide quota. Keep the Gemini project on the free tier and set its provider quotas appropriately. A custom host must replace incoming forwarded-IP headers at its trusted proxy. These legacy limits are separate from the new Make chat's durable Supabase guard.

Gemini setup was checked against the official [SDK guide](https://aistudio.google.com/docs/libraries), [SDK configuration reference](https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html), [structured output guide](https://aistudio.google.com/docs/structured-output), [model guide](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), and [free-tier pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite). The environment example above contains the selected current free-tier Flash-Lite default. Verify model availability and quotas before changing it; another model may require different thinking settings.

Run `npx tsc --noEmit`, `npm run lint`, `npm test`, and `npm run build`. `tests/chatbot.test.cjs` exercises catalogue formatting, authoritative slug mapping, request validation, privacy boundaries, rate limits, timeout and failure handling without real credentials.

With a real local key and `npm run dev` running, `node scripts/check-chatbot.cjs` sends the seven acceptance prompts and writes their replies to the ignored `chatbot-live-results.log`. It uses a real priced product from `/api/search` for the current-product question. Leave at least a minute between full runs to respect the eight-message limit. Test an invalid key by restarting the dev process with a temporary environment override; do not replace or print your saved credential.

Important application API routes include:

| Route                              | Purpose                                             |
| ---------------------------------- | --------------------------------------------------- |
| `GET /api/enquiry/chat`            | Uncached server-controlled Make chat feature state |
| `POST /api/enquiry/chat`           | Product enquiry with the existing Make AI Agent |
| `DELETE /api/enquiry/chat`         | Start a new signed chat session |
| `POST /api/chat`                   | AI product guidance with validated catalogue cards |
| `GET /api/search?q=...`            | Product search                                      |
| `GET /api/enquiry/catalogue?q=...&limit=5` | Read-only public products for enquiry assistants; [contract and Make setup](docs/ENQUIRY_CATALOGUE_API.md) |
| `POST /api/contact-lead`           | Save contact enquiry; optional ERPNext forwarding   |
| `GET /api/admin/contact-enquiries` | Contact submission inbox; no sign-in required        |
| `GET /api/instagram-reels`         | Fetch Instagram reels                               |
| `GET /api/refresh-instagram-token` | Refresh Instagram access token                      |
| `GET /api/reseller`                | Retired: HTTP 410                                   |
| `POST /api/reseller`               | Retired: HTTP 410                                   |
| `PATCH /api/reseller`              | Retired: HTTP 410                                   |
| `POST /api/wishlist/products`      | Resolve saved slugs against Supabase products       |
| `GET /api/wishlist`                | Read the signed-in user's wishlist                  |
| `POST /api/wishlist`               | Save a product or merge guest selections            |
| `DELETE /api/wishlist`             | Remove a product from the signed-in user's wishlist |
| `POST /api/razorpay/order`         | Start or resume a checkout attempt                  |
| `GET /api/admin/orders/reconciliation` | Read-only staff payment comparison             |
| `POST /api/razorpay/verify`        | Verify payment and fulfil order                     |
| `POST /api/razorpay/webhook`       | Razorpay webhook fulfilment                         |

---

# Guest Routes and Payment Verification

The middleware refreshes Supabase Auth cookies and captures referral links. The account page verifies the session with Supabase before showing profile details. Browsing, wishlist and checkout remain public; private order-history retrieval and reseller account management are not exposed.

`POST /api/razorpay/verify` validates the Razorpay HMAC before fulfilment, and `/api/razorpay/webhook` verifies its independent webhook signature. Removing site authentication does not bypass these checks.

---

# ERPNext API Permissions

The ERPNext API user needs appropriate permissions for the features enabled in the application.

Depending on configuration, this may include access to:

```text
Item
Lead
Customer
Address
Contact
Sales Order
Payment Entry
Website Reseller
```

Grant only the permissions actually required by the storefront.

Avoid using an ERPNext Administrator account as the permanent website integration user.

---

# Testing ERPNext Authentication

You can verify an ERPNext API key and API secret independently of the Next.js application.

```bash
curl -i \
  -H "Authorization: token YOUR_API_KEY:YOUR_API_SECRET" \
  "https://YOUR-ERP-DOMAIN/api/method/frappe.auth.get_logged_user"
```

A working credential pair should return HTTP `200`.

If this test succeeds while the deployed website returns `401`, check the deployment environment variables and redeploy the application.

---

# ERPNext `401 Unauthorized` Troubleshooting

A normal authentication failure looks similar to:

```text
ERPNext API failed: 401 UNAUTHORIZED
frappe.exceptions.AuthenticationError
```

Check:

```env
ERPNEXT_URL=
ERPNEXT_API_KEY=
ERPNEXT_API_SECRET=
```

Make sure:

1. The API key and API secret belong to the same ERPNext user.
2. The credentials belong to the ERPNext site referenced by `ERPNEXT_URL`.
3. No old secret remains in the production deployment.
4. The environment variable is enabled for the correct Vercel environment.
5. The application has been redeployed after changing environment variables.

If ERPNext instead reports:

```text
Failed to decrypt key
Encryption key is invalid
```

the problem is on the ERPNext/Frappe side and usually indicates encrypted credentials were created using a different site's encryption key.

Regenerating the API secret can restore API authentication, but after a site migration or database restore the proper long-term fix is to ensure the correct Frappe site encryption key has also been restored.

---

# Security

Never commit any of the following:

```env
ERPNEXT_API_KEY=
ERPNEXT_API_SECRET=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
INSTAGRAM_ACCESS_TOKEN=
CRON_SECRET=
```

The repository already ignores:

```text
.env
.env.local
```

Only variables intentionally prefixed with:

```text
NEXT_PUBLIC_
```

should be treated as browser-visible.

Never prefix ERPNext, Razorpay secret, cron secret, or Instagram access-token values with `NEXT_PUBLIC_`.

---

# Deployment

## Netlify

The website is deployed on Netlify. Preserve the existing site's build, publish,
domain and adapter settings. Next.js App Router API routes run through Netlify's
automatic Next.js adapter; no separate function is required for enquiry chat.
The repository does not pin a Netlify adapter. Its `netlify.toml` only excludes
the nonsecret chat timeout from secret scanning; build, publish and adapter
settings remain in the Netlify dashboard. See the [chat build troubleshooting
guide](docs/ENQUIRY_CHAT_SETUP.md#if-netlify-blocks-the-build-during-secret-scanning).

Typical process:

1. Use the existing Netlify project connected to this repository.
2. Configure environment variables for the intended context, including Functions
   scope for runtime server credentials. Follow the [chat preview rollout](docs/ENQUIRY_CHAT_SETUP.md)
   before enabling the product enquiry widget.
3. Build using:

```bash
npm run build
```

4. Deploy.
5. Configure the production domain.
6. Configure the Razorpay webhook.
7. Configure and test Google and email/password sign-in, guest checkout and wishlist persistence.
8. Test ERPNext authentication.
9. Perform a complete test order.

### Important environment-variable behavior

After changing server credentials such as:

```text
ERPNEXT_API_SECRET
RAZORPAY_KEY_SECRET
INSTAGRAM_ACCESS_TOKEN
```

create/redeploy a deployment so the application runs with the updated values.

---

# Razorpay Webhook Setup

Configure Razorpay to call:

```text
https://YOUR-DOMAIN/api/razorpay/webhook
```

Use the same webhook secret in both Razorpay and:

```env
RAZORPAY_WEBHOOK_SECRET=
```

Webhook signature verification uses the raw request body.

Do not parse or modify the webhook body before signature verification.

---

# Production Checklist

Before deploying production changes, verify:

- ERPNext API authentication works
- ERPNext API user has required permissions
- Products load correctly
- Product images load correctly
- Product prices are correct
- Website visibility rules work
- Quantity rules work
- Search works
- Google and email/password authentication work after provider setup
- Account page requires a verified session
- Guest browsing and checkout remain accessible
- Wishlist works
- Retired reseller account API returns HTTP 410
- Referral pricing works
- Cart persists correctly
- Checkout customer validation works
- Razorpay order creation works
- Supabase website order is created
- Razorpay checkout opens
- Payment verification succeeds
- Supabase website order becomes paid after verification
- Razorpay webhook succeeds
- Account page displays recent website orders
- Contact enquiries appear in the admin inbox (and ERPNext when configured)
- Instagram reels load
- Sitemap and robots endpoints work

---

# Build Notes

Each development server (`npm run dev`) writes to `.next-dev/<port>`. For example, servers on ports 3000 and 3001 use separate directories so starting one cannot clear the other's Webpack chunks and manifests. Production builds and `npm start` use `.next`. Git ignores these generated directories.

`next.config.js` currently allows remote HTTPS images.

The project currently allows production builds to continue even when ESLint or TypeScript build errors exist.

Because of this, run code-quality and type checks before production deployment rather than depending exclusively on `npm run build`.

---

# Data Sources

The live product source is Supabase `public.v_web_products`, accessed through `lib/catalog.ts`. `data/categories.json` supplies category definitions; `data/products.json` is retained as a legacy fixture and is not merged into the live catalogue.

ERPNext supplies referral records through `lib/reseller.ts` and optionally receives contact leads through `app/api/contact-lead/route.ts`. Contact enquiries are stored in Supabase through `lib/contact-enquiries.ts`, and website orders through `lib/website-orders.ts`.

---

# Important Files

### `lib/catalog.ts` and `lib/supabase/server.ts`

Public catalogue mapper, cached lists, collection filters, product lookup, and lazy server-only Supabase client.

### `lib/website-orders.ts`

Supabase website order creation, payment state and fulfilment helpers.

### `lib/checkout.ts`

Resolves cart products and authoritative prices before creating a payment.

### `lib/razorpay.ts`

Creates the Razorpay client and verifies checkout/webhook signatures.

### `lib/wishlist.ts`

Browser wishlist storage normalization. See `components/WishlistProvider.tsx` for shared state.

### `lib/reseller.ts`

Referral-code lookup, cookie-based reseller detection, and margin pricing.

### `lib/product-quantity.ts`

Minimum quantity and quantity-step rules.

### `app/api/instagram-reels/route.ts`

Instagram Graph API integration.

### `lib/seo.ts`

SEO helpers.

### `lib/site-config.ts`

Site URL, brand information, business address, and global SEO configuration.

### `middleware.ts`

Supabase session refresh and referral-code cookie handling.

### `components/CartProvider.tsx`

Shared client-side cart state.

---

# Brand / Site Configuration

Primary site:

```text
https://www.beyondinvitation.co.in
```

Brand:

```text
Beyond Invitation
```

Company:

```text
Bharat Agency Wedding Cards Pvt. Ltd.
```

The central site configuration lives in:

```text
lib/site-config.ts
```

---

# Contributing / Development Workflow

For application changes:

```bash
git checkout -b your-feature-branch
npm install
npm run dev
```

Before merging:

```bash
npm run build
```

Also review TypeScript and lint errors locally because the current Next.js configuration does not block production builds on those errors.

Keep secrets outside Git.

---

# License

This repository does not currently declare an open-source license.

Unless a license is added, treat the source code and business assets as proprietary to the repository owner / Beyond Invitation.

## Search and AI crawler verification

The public storefront uses the same HTML for visitors and crawlers. `robots.txt`
allows all crawler identities to access public pages and assets; account,
checkout, administration and API paths retain their existing exclusions.

Run the read-only HTTP audit against a running local server or the deployed site:

```bash
node scripts/check-crawler-access.cjs http://127.0.0.1:3000
node scripts/check-crawler-access.cjs https://www.beyondinvitation.co.in
```

This bounded check inspects robots rules for known and future crawler names,
server-rendered product details and links, canonical URLs, catalogue pagination,
the sitemap and the optional `/llms.txt` navigation index. It sends at most 19
requests, three at a time, without executing page JavaScript. Set
`CRAWLER_CHECK_TIMEOUT_MS` between 1 and 60000 to adjust its 30-second request
timeout. `llms.txt` is a convenience for tools that choose to read it; it does not
control crawler permissions or guarantee inclusion in any AI system.

Successful requests with a crawler User-Agent identify obvious application or
hosting blocks, but do not prove access from the provider's actual IP addresses.
After deploying, inspect Vercel/CDN firewall and bot-protection settings and logs
for the real crawlers. Submit `/sitemap.xml` in Google Search Console and Bing
Webmaster Tools, and use their URL inspection tools to verify indexing. Product
listing feeds and merchant-account setup require separate provider configuration.
Crawler access and valid structured data make pages eligible for discovery;
individual search engines and AI services decide indexing, citations and ranking.

---

# Beyond Invitation

**Beyond Invitation**  
Bharat Agency Wedding Cards Pvt. Ltd.

Premium wedding invitation cards, shagun envelopes, boxes, and celebration stationery.

Production website:

```text
https://www.beyondinvitation.co.in
```
