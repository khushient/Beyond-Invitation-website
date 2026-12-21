import "server-only";

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  FulfillmentAdminError,
  isSuperAdmin,
  requireAdmin,
  requireSuperAdmin,
} from "@/lib/admin-auth";
import { safeAuthRedirect } from "@/lib/auth";
import { AdminNavigation } from "@/components/admin/AdminUsersLink";

export type AdminSearch = Promise<
  Record<string, string | string[] | undefined>
>;

async function signInPath(path: string, search?: AdminSearch) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries((await search) ?? {})) {
    if (value === undefined || key === "_rsc") continue;
    for (const item of [value].flat()) params.append(key, item);
  }
  const destination = safeAuthRedirect(
    path + (params.size ? "?" + params : ""),
  );
  return "/sign-in?next=" + encodeURIComponent(destination);
}

/** Defer even the construction of the protected subtree until verification succeeds. */
export async function adminPage(
  path: string,
  search: AdminSearch | undefined,
  render: () => ReactNode,
  permission: "admin" | "super_admin" = "admin",
) {
  let actor;
  try {
    actor = await (permission === "super_admin"
      ? requireSuperAdmin()
      : requireAdmin());
  } catch (error) {
    if (error instanceof FulfillmentAdminError && error.status === 401) {
      redirect(await signInPath(path, search));
    }
    const unavailable =
      !(error instanceof FulfillmentAdminError) || error.status !== 403;
    return (
      <main className="grid min-h-screen place-items-center bg-paper p-6 text-carbon">
        <section className="max-w-md rounded-xl border border-gold/30 bg-white p-8">
          <h1 className="text-2xl font-semibold">
            {unavailable ? "Unable to verify access" : "Access Denied"}
          </h1>
          <p className="my-4">
            {unavailable
              ? "Please try again in a few minutes."
              : "Your account does not have permission to open this page."}
          </p>
          <Link href="/account" className="font-semibold underline">
            Back to my account
          </Link>
        </section>
      </main>
    );
  }
  return (
    <AdminNavigation canManageUsers={isSuperAdmin(actor.role)}>
      {await render()}
    </AdminNavigation>
  );
}
