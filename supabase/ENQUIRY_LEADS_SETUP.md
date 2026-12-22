# Contact enquiry lead management

The sales workflow lives at `/admin/contact-enquiries`. It keeps the original submission and the five dashboard summary metrics intact. A reported conversion does not create an order, invoice, payment or ERP entry. A quotation stores the details staff entered and sends nothing.

## Apply and release

1. Use a staging project first. Confirm the original [contact enquiry, design consultation and summary migrations](CONTACT_ENQUIRIES_SETUP.md) are installed. Take a database backup and retain the previous Phase 1 application build.
2. Open [20261222120000_enquiry_leads.sql](migrations/20261222120000_enquiry_leads.sql) in the Supabase SQL Editor. Run the complete file **once** as the project database owner. The owner needs access to `auth.users` for the staff email snapshot. The installation creates the trigger and backfills one lead per existing submission in one transaction. Schedule a quiet period because inserts wait for that transaction to finish. The final statement before commit requests a PostgREST schema reload.
3. Check that the two new tables have RLS enabled. Confirm that only the service role among application roles can execute the inbox, change and history RPCs. Direct table access is revoked for the three application roles. Keep the existing server-only Supabase key and admin configuration. No new environment variables are needed for deployment.
4. Run the application build and release it to staging after the database migration. Verify the checklist below. Repeat the migration and application release in the approved production window. The Phase 2 inbox requires its RPCs, so apply the database change first.
5. Use a hosted or production-mode build for access checks. The existing local development shortcut identifies loopback users as a local administrator. Use only disposable development databases with that shortcut.

## Data model and behaviour

- `website_enquiry_leads` uses the original enquiry UUID as its primary and foreign key. Each row holds a version, status, staff UUID and display label, timestamps, remarks, reopening reason and typed quotation, conversion or loss fields. Monetary columns are `numeric(15,2)`. Calendar dates use `date`, and changes use `timestamptz`. The timestamp of a Lost transition records the loss date and time. Staff labels use the Auth email at the time of the update, with a staff ID fallback.
- Existing submissions have a null status and display **Unreviewed**. An insert trigger starts later enquiries at **New**. Neither initial state represents a staff change. The inbox uses a left join, so even a missing lead row is visible and can be reviewed. An insert retry that returns the original receipt cannot reset its lead.
- `website_enquiry_status_history` stores one immutable version per staff change, including previous and new status, staff, time and the submitted details. The primary key orders history by enquiry and version. A unique operation UUID identifies retries. The application has no way to edit or delete a history entry.
- An unreviewed or active enquiry can move directly to any different sales status. Contacted means a successful conversation. Quotation details are optional. Converted requires a channel and a date no later than today in India. Lost requires a reason and Other also requires remarks. Staff confirm both closures. Reopen Lead requires a reason and a target of New, Contacted, Interested or Quotation Sent. Earlier closure details remain in history.
- Server-side search, enquiry type and status filters combine across all submissions. Search uses case-insensitive literal substrings. The count covers every match, and each 25-row page uses the submission timestamp and UUID as the cursor. Very large datasets may need additional search indexing as data volumes grow.

## Admin endpoints

Each endpoint verifies the existing Admin or Super Admin session and returns private, uncached responses.

| Method | Path                                               | Behaviour                                                                                                                                                        |
| ------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/admin/contact-enquiries`                     | Accepts optional `q`, `requirement`, `status` and `cursor`. Returns enquiries, current leads, total and next cursor.                                             |
| PATCH  | `/api/admin/contact-enquiries/[id]/status`         | Requires same-origin JSON containing `operationId`, expected `version`, target `status` and `details`. The server gets the staff UUID from the verified session. |
| GET    | `/api/admin/contact-enquiries/[id]/status-history` | Returns the latest lead and newest 25 changes. Pass `nextBefore` as `before` to retrieve older versions.                                                         |

A single database function locks the lead, checks the operation and expected version, updates the current record and appends history. Both writes roll back on error. Retry the exact same operation after a lost response. An intervening update or a reused UUID with different details returns HTTP 409. **Reload latest** replaces the unsaved draft with the current record. Review that record before editing again.

## Manual staging checklist

- [ ] Verify signed-out visitors receive 401 and customers receive 403 on all three endpoints. Check both staff roles, same-origin enforcement and private response headers.
- [ ] Check that historical enquiries start Unreviewed. Submit a new test enquiry, retry its receipt, and confirm there is one New lead. Verify the original submission, design consultation details and Phase 1 totals.
- [ ] With more than 25 records, combine search, type and status. Check the count, load more, clear filters, and confirm no duplicate rows. Move a lead out of the filter and check the count and selection.
- [ ] Skip from New to Quotation Sent and save a zero amount and a decimal amount on separate leads. Check rupee formatting, calendar dates, remarks and staff attribution.
- [ ] Cancel a closure. Try a future conversion and an incomplete loss. Confirm a valid showroom conversion, reopen it with a reason, then mark it Lost using Other and remarks. Inspect the permanent history in reverse order. Confirm orders and payments did not change.
- [ ] Open one lead in two sessions. Save from each and verify the stale editor offers Reload latest. Test a lost response and retry without duplicate history.
- [ ] Verify a 375 px phone, tablet and desktop. Check keyboard and touch access to the conditional fields, confirmation dialog, Save Changes, Cancel, history and reopen action.

## Isolated automated tests

Run `npm test` with the existing [PGlite test environment](../docs/ADMIN_ACCESS_TECHNICAL.md#local-checks) to include database tests. The optional Chromium test uses a local development server for the page and scripts. It intercepts the inbox API and runs the real handlers against an in-memory database with test accounts. It does not use a hosted database.

Start a separate local development server with test-only settings on port 38643. In another PowerShell window, from the project root, run the following commands. Adjust the Chromium executable path for the installed browser.

```powershell
$fixture = Join-Path $env:TEMP "beyond-lead-tests"
npm.cmd install --prefix $fixture --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3 playwright-core@1.60.0
$env:ADMIN_PGLITE_PATH = Join-Path $fixture "node_modules/@electric-sql/pglite"
$env:LEAD_PLAYWRIGHT_PATH = Join-Path $fixture "node_modules/playwright-core"
$env:LEAD_CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:LEAD_BROWSER_PORT = "38643"
node --test tests/enquiry-leads.test.cjs tests/enquiry-leads-browser.test.cjs
```

## Rollback

1. Stop new staff updates and allow pending saves to finish. Restore the previous Phase 1 application build and confirm that the original inbox and summary work.
2. Leave the additive migration and insert trigger installed. This retains every staff change and keeps new submissions classified correctly during rollback. If a database owner must suspend lead writes, revoke execution of `public.website_enquiry_change_status(uuid,uuid,uuid,integer,text,jsonb)` from `service_role` after the application rollback.
3. If the trigger itself is preventing customer submissions, a database owner can disable only the `website_enquiry_start_lead` trigger on `public.website_contact_enquiries` during the incident. Record the affected submission IDs. Re-enable it when repaired and review any missing leads, which appear Unreviewed. Do not drop the tables or replay the one-time migration.
4. Before restoring Phase 2, verify the trigger, restore any revoked execute grant, reload the PostgREST schema cache and repeat the staging checklist.
