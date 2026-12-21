import "server-only";

import {
  adminSettings,
  FulfillmentAdminError,
  requireSuperAdmin,
  roleForUser,
  UUID,
} from "@/lib/admin-auth";
import { normalizeAuthEmail } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AccountPreview, AdminDirectory } from "./user-types";

function fail(status: number, message: string): never {
  throw new FulfillmentAdminError("ADMIN_USERS_" + status, message, status);
}

const unavailable = () =>
  fail(503, "Admin Users is temporarily unavailable. Please try again.");
const missing = () =>
  fail(
    404,
    "No registered account was found. Check the email address or ask the person to register first.",
  );

async function access(kind: "search" | "directory" | "change") {
  const actor = await requireSuperAdmin();
  const db = getSupabaseAdminClient();
  const { data, error } = await db.rpc("website_admin_allow", {
    p_actor: actor.id,
    p_kind: kind,
  });
  if (error || typeof data !== "boolean") return unavailable();
  if (!data)
    fail(429, "Too many requests. Please wait a minute and try again.");
  return { db, actor };
}

function settings() {
  const { owners, legacy } = adminSettings();
  return { p_owners: owners, p_legacy: legacy };
}

function emailAddress(input: unknown) {
  try {
    if (typeof input === "string") {
      const email = normalizeAuthEmail(input);
      const [name, domain] = email.split("@");
      if (
        name.length <= 64 &&
        !/^\.|\.$|\.\.|[\x00-\x1f\x7f<>,;:"\\()[\]]/.test(name) &&
        domain
          .split(".")
          .every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
      )
        return email;
    }
  } catch {
    /* Always return the same validation message. */
  }
  return fail(400, "Enter a valid registered email address.");
}

export async function findAccount(input: unknown): Promise<AccountPreview> {
  const { db } = await access("search");
  const email = emailAddress(input);
  const { data: id, error } = await db.rpc("website_admin_find", {
    p_email: email,
  });
  if (error) return unavailable();
  if (!id) return missing();
  if (typeof id !== "string" || !UUID.test(id)) return unavailable();
  const {
    data: { user },
    error: authError,
  } = await db.auth.admin.getUserById(id);
  if (authError?.status === 404) return missing();
  if (authError || !user) return unavailable();
  if (
    user.id !== id ||
    user.is_anonymous ||
    user.email?.toLowerCase() !== email
  )
    return missing();
  const name = [user.user_metadata?.full_name, user.user_metadata?.name].find(
    (value) => typeof value === "string" && value.trim(),
  );
  const role = roleForUser(user);
  return {
    id,
    email,
    role,
    name: name?.trim().slice(0, 120) || null,
    verified: Boolean(user.email_confirmed_at),
    registeredAt: user.created_at ?? null,
    legacy: role === "admin" && user.app_metadata?.role !== "admin",
  };
}

export async function listAdministrators(
  params: URLSearchParams,
): Promise<AdminDirectory> {
  const { db } = await access("directory");
  const query = params.get("q")?.trim() ?? "";
  const page = params.get("page") ?? "1";
  if (
    !/^[1-9]\d{0,5}$/.test(page) ||
    query.length > 254 ||
    query.includes("\0")
  ) {
    fail(400, "Choose a valid page and search term.");
  }
  const { data, error } = await db.rpc("website_admin_directory", {
    ...settings(),
    p_query: query,
    p_page: Number(page),
  });
  if (
    error ||
    !data ||
    !Array.isArray(data.users) ||
    !Array.isArray(data.history)
  )
    return unavailable();
  return data;
}

export async function changeAdministrator(body: Record<string, unknown>) {
  const { db, actor } = await access("change");
  const { action, id, email } = body;
  if (
    (action !== "grant" && action !== "revoke") ||
    typeof id !== "string" ||
    !UUID.test(id)
  ) {
    fail(400, "Choose an account and a valid access change.");
  }
  const target = id.toLowerCase();
  const config = settings();
  if (actor.id === target || config.p_owners.includes(target)) {
    fail(403, "Super Admin access cannot be changed here.");
  }
  // Revocation is available even for old phone-only or unverified administrators.
  // The SQL reservation requires an exact match with the stored address, including
  // legacy formats that a new registration may no longer accept.
  const expectedEmail = action === "revoke" && typeof email === "string" &&
    email.length <= 320 && !email.includes("\0") ? email.toLowerCase() : emailAddress(email);

  // This RPC re-reads auth.users by UUID, checks the preview email, confirmation
  // and current role, and creates the durable audit reservation before any write.
  const { data, error } = await db.rpc("website_admin_begin", {
    ...config,
    p_actor: actor.id,
    p_target: target,
    p_email: expectedEmail,
    p_action: action,
  });
  if (error || !data) return unavailable();
  switch (data.result) {
    case "missing":
      return missing();
    case "denied":
      return fail(403, "This account cannot be changed here.");
    case "busy":
      return fail(
        409,
        "An access change is in progress. Refresh the list before trying again.",
      );
    case "failed":
      return fail(
        409,
        "The account changed or is unable to receive access. Check the registered email and verification status.",
      );
    case "unchanged":
      return { changed: false };
    case "pending":
      break;
    default:
      return unavailable();
  }
  if (typeof data.operation !== "string" || !UUID.test(data.operation))
    return unavailable();

  // Supabase merges these two keys into app_metadata. Never echo a metadata
  // snapshot back to Auth, where it could overwrite a concurrent provider change.
  const role = action === "grant" ? "admin" : "customer";
  try {
    const updated = await db.auth.admin.updateUserById(target, {
      app_metadata: { role, bi_admin_operation: data.operation },
    });
    if (
      !updated.error &&
      updated.data.user?.id === target &&
      updated.data.user.app_metadata?.role === role &&
      updated.data.user.app_metadata.bi_admin_operation === data.operation
    )
      return { changed: true };
  } catch {
    /* The network may have failed after the transaction committed. */
  }

  try {
    const resolved = await db.rpc("website_admin_resolve", {
      p_actor: actor.id,
      p_operation: data.operation,
    });
    if (!resolved.error && resolved.data === "succeeded")
      return { changed: true };
    if (!resolved.error && resolved.data === "failed") {
      return fail(
        503,
        "Access was not changed. Check the account and try again.",
      );
    }
  } catch (error) {
    if (error instanceof FulfillmentAdminError) throw error;
  }
  return fail(
    503,
    "The result is uncertain. Refresh Recent access changes in two minutes before retrying.",
  );
}
