import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { headers } from "next/headers";
import { cache } from "react";
import type { User } from "@supabase/supabase-js";
import { isLocalAdminRequest } from "@/lib/admin/local-access";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type UserRole = "customer" | "admin" | "super_admin";
type Actor = Readonly<{ id: string; role: UserRole }>;

export class FulfillmentAdminError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "FulfillmentAdminError";
  }
}

function ids(value?: string) {
  return Array.from(new Set((value ?? "").split(",")
    .map(id => id.trim().toLowerCase()).filter(id => UUID.test(id))));
}

export function adminSettings() {
  return {
    owners: ids(process.env.SUPER_ADMIN_USER_IDS),
    legacy: ids(process.env.ADMIN_USER_IDS),
  };
}

export function isSuperAdmin(role: UserRole) {
  return role === "super_admin";
}

export function isAdmin(role: UserRole) {
  return role === "admin" || isSuperAdmin(role);
}

/** Only call with an Auth-server response. An explicit customer role overrides legacy access. */
export function roleForUser(user: Pick<User, "id" | "app_metadata" | "is_anonymous" | "banned_until" | "deleted_at">): UserRole {
  if (user.is_anonymous || user.deleted_at || (user.banned_until && Date.parse(user.banned_until) > Date.now())) {
    return "customer";
  }
  const { owners, legacy } = adminSettings();
  const id = user.id.toLowerCase();
  if (owners.includes(id)) return "super_admin";
  const role = user.app_metadata?.role;
  if (role === "admin" || (role !== "customer" && legacy.includes(id))) return "admin";
  return "customer";
}

// React cache is scoped to one Server Component render. Never persist users in the Next data cache.
export const getCurrentAuthenticatedUser = cache(async (): Promise<User | null> => {
  try {
    const client = await getSupabaseAuthServerClient();
    const { data: { user }, error } = await client.auth.getUser();
    if (error && (error.status === 0 || (error.status ?? 0) >= 500 || error.status === 429)) throw error;
    if (error || !user || !UUID.test(user.id) || user.is_anonymous) return null;
    return user;
  } catch {
    throw new FulfillmentAdminError("AUTH_UNAVAILABLE", "Sign-in verification is temporarily unavailable.", 503);
  }
});

// Route handlers have no React render cache. Share a verified actor only with this call chain.
const routeActor = new AsyncLocalStorage<Actor>();

async function currentActor(): Promise<Actor | null> {
  const actor = routeActor.getStore();
  if (actor) return actor;
  if (process.env.NODE_ENV === "development" && isLocalAdminRequest(await headers())) {
    // Keep the development identity separate from real Supabase accounts and sessions.
    return { id: "00000000-0000-0000-0000-000000000000", role: "super_admin" };
  }
  const user = await getCurrentAuthenticatedUser();
  return user && { id: user.id.toLowerCase(), role: roleForUser(user) };
}

export async function getCurrentUserRole() {
  return (await currentActor())?.role ?? null;
}

export async function requireAdmin() {
  const actor = await currentActor();
  if (!actor) throw new FulfillmentAdminError("SIGN_IN_REQUIRED", "Sign in to continue.", 401);
  if (!isAdmin(actor.role)) throw new FulfillmentAdminError("ADMIN_REQUIRED", "Administrator access is required.", 403);
  return actor;
}

export const getFulfillmentAdmin = requireAdmin;

export async function requireSuperAdmin() {
  const actor = await requireAdmin();
  if (!isSuperAdmin(actor.role)) throw new FulfillmentAdminError("SUPER_ADMIN_REQUIRED", "Super Admin access is required.", 403);
  return actor;
}

export const adminHeaders = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

/** Check identity before parsing input, reading data or running any handler. */
export function withAdminApi<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
  permission: "admin" | "super_admin" = "admin",
) {
  return async (...args: Args): Promise<Response> => {
    try {
      const actor = await (permission === "super_admin" ? requireSuperAdmin() : requireAdmin());
      const response = await routeActor.run(actor, () => handler(...args));
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      if (error instanceof FulfillmentAdminError) {
        return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: adminHeaders });
      }
      return Response.json({ error: "The admin service is temporarily unavailable." }, { status: 503, headers: adminHeaders });
    }
  };
}
