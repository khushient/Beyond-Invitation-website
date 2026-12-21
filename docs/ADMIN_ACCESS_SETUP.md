# Managing admin access at Beyond Invitation

Use your usual website account. You can add and remove staff from **My Account → Admin Dashboard → Admin Users**. After the one-time setup, ordinary staff changes need no SQL, passwords from employees or website deployments.

## Who can do what

| Website feature                                                              | Customer | Admin | Super Admin |
| ---------------------------------------------------------------------------- | -------- | ----- | ----------- |
| Shop, check out and see their own orders                                     | Yes      | Yes   | Yes         |
| Manage items, imports, blogs, orders, shipping, printing files and enquiries | No       | Yes   | Yes         |
| Review shopping activity and payment reconciliation                          | No       | Yes   | Yes         |
| Use Merchant Center subject to its existing configuration                    | No       | Yes   | Yes         |
| Open Admin Users, find a registered account and see access history           | No       | No    | Yes         |
| Grant or revoke ordinary Admin access                                        | No       | No    | Yes         |
| Change a Super Admin or their own permissions in the dashboard               | No       | No    | No          |

New registrations are customers. Super Admin is the owner role. Keep this role limited to the people who should control staff access. Everyone should have their own account.

## Add an administrator

1. Ask the staff member to register on your website with email and password or Google. They must confirm their email. You never need their password.
2. Sign in to your owner account and open **My Account → Admin Dashboard → Admin Users**. The direct address is `/admin/users` on your website.
3. Under **Add Administrator**, enter the complete registered email and select **Search User**. The search ignores capitalization. No account is created.
4. Check the email with the employee. Names are supplied by users and can be changed. Check **Verified**, **Customer** and the registration date. A missing name is fine.
5. Select **Grant Admin Access**. Read the name and address again in the confirmation, then confirm. **Cancel** leaves the account unchanged.
6. Look for the success message. Check **Existing Administrators** and **Recent access changes**. Ask the employee to refresh **My Account** and open **Admin Dashboard** using the same login.

If the account is missing, check the spelling and which Google account they used. If it is unverified, ask them to confirm their email and search again. Existing administrators already have access. Super Admin accounts are protected.

## Remove an administrator

1. In **Existing Administrators**, search by name or email. Use **View Details** to confirm the account.
2. Select **Revoke Admin Access**. Confirm the name and address, then confirm removal.
3. Check the success message and recent activity. The person keeps their customer login, orders and other information. They cannot make another protected request, even with their existing session.
4. Information already displayed, copied or downloaded cannot be recalled. Previously issued temporary file links can work until they expire. Staff should sign out on shared devices and protect any local Merchant files and drafts.

To restore ordinary access, search for the verified account and grant it again. You cannot change your own access or another Super Admin here.

## Read the dashboard

**Total Administrators** includes Super Admins. **Total Super Admins** is the number of owner accounts within that total. Search filters the list only. The list shows 20 people per page. A dash means the date or other information is unavailable. Older and owner accounts may have no known start date.

**Recent access changes** shows the last 20 dashboard requests. Times use Indian Standard Time. Emails come from the accounts as they exist today. Open **Account IDs** for the permanent IDs of the person who requested the change and the target account.

| Result                         | What to do                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Succeeded                      | The change was saved. A migration keeps the same level of access.                      |
| Unchanged                      | The account already had the requested access.                                          |
| Failed or denied               | The request did not complete. Verify the account before trying again.                  |
| Pending or an uncertain result | Wait two minutes, then select **Refresh**. Check the list and history before retrying. |

If you see a rate limit, wait a minute. If your session expires, sign in again. If the page cannot load, check the connection, refresh and have the person managing the website check the setup below. Avoid repeatedly pressing a confirmation button. Access history cannot be edited or deleted here. Owner configuration and changes made outside the dashboard are separate from this history.

## One-time setup for the owner and website manager

Do this first on a separate test site with its own Supabase project and test accounts. Keep access to Netlify and Supabase while setting up the website. Do not put production keys into previews or an untrusted branch.

### 1. Find your account ID

1. In Supabase, check **Authentication → Sign In / Providers → Email** and make sure **Confirm email** is enabled. Sign up on the website as the owner and confirm your email. Make sure you can sign in.
2. Open the correct project in the [Supabase dashboard](https://supabase.com/dashboard). Choose **Authentication → Users** and search for your exact registration email. See [Supabase user management](https://supabase.com/docs/guides/auth/managing-user-data).
3. Open the matching record. Copy **User UID** or **User ID**, a long ID with hyphens. This is the UUID. Do not use an email, a Google ID, an order number or a project ID.
4. Repeat only for any other trusted owners. Accounts in different projects have different IDs.

### 2. Install the database change once

1. Have the database owner confirm the project name and a current backup. Use a test project first.
2. Open [20261221_admin_access.sql](../supabase/migrations/20261221_admin_access.sql) in this repository. Copy the whole file, including the first and last transaction statements.
3. In **Supabase → SQL Editor → New query**, paste the file and select **Run** once as the database owner. If your team uses a migration pipeline, apply this migration once through that pipeline instead. Do not replay old migrations.
4. Wait for success. If it fails, stop the rollout and have the website manager check the project, existing migration history and database permissions. The application needs the complete migration for staff management.
5. In the test project check a new signup, a Google login and a grant followed by a revoke. The migration installs a database trigger on Supabase Auth, so test these before using it in production. See [Supabase guidance on Auth triggers](https://supabase.com/docs/guides/auth/managing-user-data).

This creates a small list of ordinary administrator IDs, a protected access history, request limits and server-only functions. The initial setup reads existing Admin roles. It does not change existing accounts or orders.

### 3. Set Netlify variables before deploying

Open the correct site, then **Project configuration → Environment variables → Add a variable → Add a single variable**. Edit an existing variable if present. Choose the intended deploy context. For server variables include **Functions** if scopes are available. Keep private variables server-only. Public Supabase settings must be available at build time and to the running site. See [Netlify environment settings](https://docs.netlify.com/build/environment-variables/get-started/) and [runtime scopes](https://docs.netlify.com/build/functions/environment-variables/).

| Variable                        | Value                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`      | Existing Supabase project URL                                                                          |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Existing public anon or publishable key                                                                |
| `SUPABASE_SECRET_KEY`           | Server secret for the same project. The existing `SUPABASE_SERVICE_ROLE_KEY` also works. Set only one. |
| `SUPER_ADMIN_USER_IDS`          | Your confirmed owner UUID. For several owners, separate their UUIDs with commas.                       |
| `ADMIN_USER_IDS`                | Temporary list of existing ordinary staff. Leave empty on a new setup.                                 |

Paste just the value into Netlify. For example, the owner variable's value would look like `your-supabase-user-uuid` with the actual UUID in place of the placeholder. Do not add quotes or put the variable name in the value. Never give server variables a `NEXT_PUBLIC_` prefix. Never send staff the Supabase secret key.

**Do not copy the whole old list into the owner setting.** Review each existing UUID. Keep only trusted staff on the old list during the transition. An account on that list receives ordinary Admin access unless it has an explicit customer role. Only the new owner setting grants Super Admin access.

### 4. Deploy and verify your first login

1. Make sure the intended version of this code is on the branch Netlify deploys. A local workspace change alone will not reach the site. Confirm the migration and variables first. Keep the existing build command, Next.js adapter and publish settings.
2. Deploy the reviewed branch through the site's existing release workflow. If the code is already on that branch, use **Netlify → Deploys → Trigger deploy → Deploy site**. Check the deploy log, the published version and the domain. Environment changes require a new deployment.
3. Open a private browser window. Visit `/admin/users` while signed out. Sign in with the exact owner account. You should return to **Admin Users**. Confirm your own **Super Admin** badge, the expected totals and the absence of a revoke button for owners.
4. In another browser, check that a customer cannot open the dashboard. An ordinary administrator should see the dashboard and no **Admin Users** link.
5. Test email and Google sign-in using the existing [authentication setup](../supabase/AUTH_SETUP.md). Check the website domain and callback allowlist if Google returns to the wrong site.

### 5. Retire the old staff list safely

1. Keep your working owner session open. Confirm a second owner login in a private window before removing old settings.
2. Compare the original Netlify `ADMIN_USER_IDS` values with **View Details → Account ID**. Resolve missing, mistyped, inactive or unexpected accounts before proceeding. Existing accounts already stored as Admin need no conversion.
3. For each trusted **Legacy access** row, verify the email and select **Migrate Admin Access**. Confirm. This saves ordinary access in Supabase and removes the legacy label. Ask anyone with an unverified email to confirm it first. A missing historical start date stays blank.
4. Revoke anyone who should no longer have access. Revocation saves an explicit customer role that takes priority over the old list. Remove unused IDs from the old setting too.
5. When no required staff rely on legacy access, clear or remove **only** `ADMIN_USER_IDS` in Netlify. Keep `SUPER_ADMIN_USER_IDS`. Deploy again and retest the owner and a migrated administrator. Further ordinary grants and revocations take effect directly from the dashboard.

## Recovery and rollback

**If the owner cannot sign in**, try the original Google account or the normal password reset first. If you can sign in but see **Access Denied**, check which website account is signed in and compare its Supabase UUID with `SUPER_ADMIN_USER_IDS` in the correct Netlify context. Correct that variable, preserve any other trusted owners, redeploy the secured version and sign in again. A replacement account has a new UUID even if it reuses an email address. If necessary, register and verify a replacement owner first and add its UUID through Netlify. Confirm access before removing the former owner. Review any separate ordinary role on that former account.

**If a staff change went wrong**, restore the intended role using the opposite dashboard action. If the result is uncertain, wait two minutes and refresh. A committed change and its success record are saved together. An abandoned pending request expires and cannot later apply. If history remains unavailable, pause changes and have the website manager check the migration, server credential and Auth service. Never delete a customer account to remove admin rights.

**If the release fails**, keep the dashboard closed to the public. Prefer a corrected secured build or a known secured release. Earlier versions of this repository allowed public admin access. Before any rollback to such a version, block both `/admin` and `/api/admin` and all descendants at the host, including alternate domains. Keep those blocks until protection is restored. A code rollback does not undo role changes. Do not restore an obsolete allowlist over revoked permissions.

Leave the additive database objects and history in place during an application rollback. If the Auth trigger itself causes problems, a database owner can pause staff changes, restrict the management routes and follow the [technical rollback procedure](ADMIN_ACCESS_TECHNICAL.md#database-rollback). Do not delete the history, orders or users.

## Release checklist

- [ ] Correct Supabase project, confirmed owner UUID and tested owner sign-in.
- [ ] Migration and grant/revoke workflow verified on a separate test project.
- [ ] Netlify variables set for the correct context. No production credentials in untrusted previews.
- [ ] Old public deployments and aliases restricted. Existing database and storage permissions reviewed.
- [ ] Reviewed build deployed and verified on the intended domain.
- [ ] Guests directed to sign-in, customers denied, staff permissions and both login methods checked.
- [ ] Legacy staff migrated, old setting retired and owner access rechecked.
- [ ] Test orders, cart, checkout, public blogs and payment reconciliation checked in the test environment.

For the route inventory, database details and isolated checks, see [Technical notes](ADMIN_ACCESS_TECHNICAL.md).
