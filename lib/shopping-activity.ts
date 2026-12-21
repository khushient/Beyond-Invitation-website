import "server-only";
import { requireAdmin } from "@/lib/admin-auth";

import { createHash, randomBytes } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { fetchErpProductsBySlugs } from "@/lib/catalog";
import { COOKIE_NAME, COOKIE_VERSION } from "@/lib/cookie-consent";
import { readShoppingEnquiryReceipt } from "@/lib/shopping-enquiry-receipt";
import {
  SHOPPING_ACTIVITY_IDENTITY_HEADER,
  SHOPPING_ACTIVITY_MAX_ITEMS,
  type ShoppingSnapshot,
  type ShoppingChange,
  type ShoppingProduct,
  type ShoppingSession,
  type ShoppingActivityPage,
  type ShoppingHistoryPage,
} from "@/lib/shopping-activity-types";

export const SHOPPING_VISITOR_COOKIE = "beyond_shopping_visitor";
export const shoppingActivityHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  Vary: "Cookie",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/;
const PAGE_SIZE = 25;
const SESSION_COLUMNS = "id,user_id,contact_enquiry_id,cart,wishlist,created_at,updated_at";
const SCHEMA_HELP =
  "Shopping activity storage is not installed or needs updating. Apply supabase/migrations/20261207_shopping_activity.sql followed by supabase/migrations/20261207_shopping_activity_contacts.sql; see supabase/SHOPPING_ACTIVITY_SETUP.md.";
const RATE_SALT = randomBytes(32);
const rateBuckets = new Map<string, number>();
let rateWindow = 0;
let rateTotal = 0;

type SessionRow = {
  id: string;
  user_id: string | null;
  contact_enquiry_id: string | null;
  cart: ShoppingSnapshot["cart"];
  wishlist: string[];
  created_at: string;
  updated_at: string;
};
type EventRow = { id: string; changes: ShoppingChange[]; created_at: string };
type DbError = { code?: string; message?: string } | null;

export class ShoppingActivityError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "ShoppingActivityError";
  }
}

function cookieValues(request: Request, name: string) {
  return (request.headers.get("cookie") || "").split(";").flatMap((part) => {
    const index = part.indexOf("=");
    if (index < 0 || part.slice(0, index).trim() !== name) return [];
    try {
      return [decodeURIComponent(part.slice(index + 1).trim())];
    } catch {
      return [""];
    }
  });
}

export function hasShoppingConsent(request: Request) {
  const values = cookieValues(request, COOKIE_NAME);
  return (
    values.length > 0 &&
    values.every((value) => value === `${COOKIE_VERSION}:accepted`)
  );
}

/** Per-process abuse protection; no IP addresses are persisted or returned. */
export function takeShoppingAllowance(request: Request) {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== rateWindow) {
    rateWindow = minute;
    rateTotal = 0;
    rateBuckets.clear();
  }
  const forwarded =
    process.env.VERCEL === "1"
      ? request.headers.get("x-vercel-forwarded-for") ||
        request.headers.get("x-forwarded-for")
      : request.headers.get("x-forwarded-for") ||
        request.headers.get("x-real-ip");
  const ip = (forwarded || "local").split(",")[0].trim().slice(0, 128);
  const key = createHash("sha256").update(RATE_SALT).update(ip).digest("hex");
  const count = rateBuckets.get(key) ?? 0;
  if (
    count >= 120 ||
    rateTotal >= 5000 ||
    (!rateBuckets.has(key) && rateBuckets.size >= 5000)
  )
    return false;
  rateBuckets.set(key, count + 1);
  rateTotal += 1;
  return true;
}

export function requireShoppingOrigin(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw new ShoppingActivityError("This request is not allowed.", 403);
  }
}

export function shoppingVisitorCookie(value: string, clear = false) {
  return `${SHOPPING_VISITOR_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : 90 * 86400}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export function validateShoppingSnapshot(
  body: unknown,
): ShoppingSnapshot & { requestId: string } {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new ShoppingActivityError("Send a shopping snapshot.");
  const value = body as Record<string, unknown>;
  if (typeof value.requestId !== "string" || !UUID.test(value.requestId))
    throw new ShoppingActivityError("Invalid activity reference.");
  if (
    !Array.isArray(value.cart) ||
    !Array.isArray(value.wishlist) ||
    value.cart.length > SHOPPING_ACTIVITY_MAX_ITEMS ||
    value.wishlist.length > SHOPPING_ACTIVITY_MAX_ITEMS
  ) {
    throw new ShoppingActivityError(
      "The shopping snapshot is too large or invalid.",
    );
  }
  const cart = value.cart
    .map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item))
        throw new ShoppingActivityError("Invalid cart item.");
      const entry = item as Record<string, unknown>;
      const slug = typeof entry.slug === "string" ? entry.slug.trim() : "";
      if (
        !SLUG.test(slug) ||
        typeof entry.quantity !== "number" ||
        !Number.isSafeInteger(entry.quantity) ||
        entry.quantity < 1 ||
        entry.quantity > 1_000_000_000
      )
        throw new ShoppingActivityError("Invalid cart item.");
      return { slug, quantity: entry.quantity };
    })
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const wishlist = value.wishlist
    .map((item) => {
      const slug = typeof item === "string" ? item.trim() : "";
      if (!SLUG.test(slug))
        throw new ShoppingActivityError("Invalid wishlist item.");
      return slug;
    })
    .sort();
  if (
    new Set(cart.map((item) => item.slug)).size !== cart.length ||
    new Set(wishlist).size !== wishlist.length
  )
    throw new ShoppingActivityError(
      "Duplicate shopping items are not allowed.",
    );
  return { requestId: value.requestId.toLowerCase(), cart, wishlist };
}

export async function readShoppingSnapshot(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new ShoppingActivityError("Send JSON.", 415);
  const limit = 256 * 1024;
  if (Number(request.headers.get("content-length")) > limit)
    throw new ShoppingActivityError("The shopping snapshot is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ShoppingActivityError("Send a shopping snapshot.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new ShoppingActivityError(
          "The shopping snapshot is too large.",
          413,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ShoppingActivityError("Send valid JSON.");
  }
  return validateShoppingSnapshot(body);
}

function storageError(error: DbError): never {
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error?.code || ""))
    throw new ShoppingActivityError(SCHEMA_HELP, 503);
  if (error?.code === "23505")
    throw new ShoppingActivityError(
      "This activity reference has already been used.",
      409,
    );
  if (error?.code === "22023")
    throw new ShoppingActivityError("Invalid shopping snapshot.");
  throw new ShoppingActivityError(
    "Shopping activity is temporarily unavailable.",
    503,
  );
}

/** Records only validated product references; identity is always verified server-side. */
export async function saveShoppingSnapshot(
  request: Request,
  snapshot: ShoppingSnapshot & { requestId: string },
): Promise<string | null> {
  const storedVisitors = cookieValues(request, SHOPPING_VISITOR_COOKIE);
  const storedVisitor =
    storedVisitors.length === 1 && UUID.test(storedVisitors[0])
      ? storedVisitors[0].toLowerCase()
      : null;
  if (!storedVisitor && !snapshot.cart.length && !snapshot.wishlist.length)
    return null;
  const expected = request.headers.get(SHOPPING_ACTIVITY_IDENTITY_HEADER);
  if (
    expected !== "guest" &&
    (typeof expected !== "string" || !UUID.test(expected))
  )
    throw new ShoppingActivityError("Missing shopping identity.", 409);
  const auth = await getSupabaseAuthServerClient();
  const {
    data: { user },
    error: authError,
  } = await auth.auth.getUser();
  if (authError && authError.name !== "AuthSessionMissingError")
    throw new ShoppingActivityError("Your session could not be verified.", 503);
  const userId = user?.id ?? null;
  if ((userId ?? "guest").toLowerCase() !== expected.toLowerCase())
    throw new ShoppingActivityError(
      "Your account changed. Refresh shopping activity.",
      409,
    );
  // The first event UUID is random. Reusing it for the initial identifier also
  // makes a retry stable if the first response (and Set-Cookie) was lost.
  const visitor = storedVisitor ?? snapshot.requestId;
  const enquiryId = readShoppingEnquiryReceipt(request, userId ?? "guest");
  const { error } = await getSupabaseAdminClient().rpc(
    "record_website_shopping_snapshot_with_contact",
    {
      p_request_id: snapshot.requestId,
      p_visitor_id: visitor,
      p_user_id: userId,
      p_cart: snapshot.cart,
      p_wishlist: snapshot.wishlist,
      p_contact_enquiry_id: enquiryId,
    },
  );
  if (error) storageError(error);
  return storedVisitor ? null : shoppingVisitorCookie(visitor);
}

function cursor(value?: string | null): { id: string; time: string } | null {
  if (!value) return null;
  try {
    if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value))
      throw new Error();
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      typeof parsed.id !== "string" ||
      !UUID.test(parsed.id) ||
      typeof parsed.time !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(
        parsed.time,
      ) ||
      !Number.isFinite(Date.parse(parsed.time))
    )
      throw new Error();
    return parsed;
  } catch {
    throw new ShoppingActivityError("Invalid shopping activity page.");
  }
}
function nextCursor(row: { id: string; time: string }) {
  return Buffer.from(JSON.stringify(row)).toString("base64url");
}

async function productsFor(slugs: string[]) {
  const unique = [...new Set(slugs)];
  const result = new Map<string, ShoppingProduct>();
  // Activity must remain readable when catalogue requests are slow. A bounded
  // subset is enriched; other references retain their slug and unavailable flag.
  const deadline = Date.now() + 6000;
  for (
    let offset = 0;
    offset < Math.min(unique.length, 400) && Date.now() < deadline;
    offset += 40
  ) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const batchReads = Promise.all(
      Array.from({ length: 4 }, async (_, i) => {
        const batch = unique.slice(offset + i * 10, offset + (i + 1) * 10);
        if (!batch.length) return;
        try {
          const products = await fetchErpProductsBySlugs(batch);
          products.forEach((product) =>
            result.set(product.slug, {
              slug: product.slug,
              name: product.name,
              itemCode: product.itemCode,
              image: product.images[0] || null,
              price:
                Number.isFinite(product.price) && product.price > 0
                  ? product.price
                  : null,
              available: true,
            }),
          );
        } catch {
          /* Activity remains readable during catalogue outages. */
        }
      }),
    );
    await Promise.race([
      batchReads,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
      }),
    ]);
    if (timer) clearTimeout(timer);
  }
  return (slug: string): ShoppingProduct =>
    result.get(slug) ?? {
      slug,
      name: slug,
      itemCode: "",
      image: null,
      price: null,
      available: false,
    };
}

/** Do not guess a foreign country code from an unqualified checkout number. */
export function normalizeShoppingPhone(value: unknown, accountNumber = false): string | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const raw = value.trim();
  if (!raw || !/^[+\d\s().-]+$/.test(raw)) return null;
  const compact = raw.replace(/[\s().-]/g, "");
  const international = compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
  if (international.startsWith("+"))
    return /^\+[1-9]\d{7,14}$/.test(international) ? international : null;
  // Supabase's phone field already includes its country code, even without +.
  if (accountNumber) return /^[1-9]\d{7,14}$/.test(compact) ? `+${compact}` : null;
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  if (/^0[6-9]\d{9}$/.test(compact)) return `+91${compact.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`;
  return null;
}

type ContactDetails = { name: string | null; email: string | null; phone: string | null };
function contactText(value: unknown, limit: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : null;
}

async function contactsFor(page: SessionRow[], db: ReturnType<typeof getSupabaseAdminClient>) {
  const users = new Map<string, ContactDetails>();
  const enquiries = new Map<string, ContactDetails>();
  const checkouts = new Map<string, ContactDetails>();
  const userIds = [...new Set(page.flatMap((row) => row.user_id ? [row.user_id] : []))];
  const enquiryIds = [...new Set(page.flatMap((row) => row.contact_enquiry_id ? [row.contact_enquiry_id] : []))];
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reads = [
    ...userIds.map(async (userId) => {
      try {
        const { data: { user }, error } = await db.auth.admin.getUserById(userId);
        if (error || !user) return;
        users.set(userId, {
          name: contactText(user.user_metadata?.full_name ?? user.user_metadata?.name, 200),
          email: contactText(user.email, 320),
          phone: normalizeShoppingPhone(user.phone, true),
        });
      } catch { /* Account lookup failures do not hide activity. */ }
    }),
    ...userIds.map(async (userId) => {
      try {
        // Per-user bounds prevent one frequent purchaser from exhausting the page budget.
        // An order is a submitted checkout, including unpaid orders; it is not payment proof.
        const { data, error } = await db.from("website_orders")
          .select("customer_name,customer_email,customer_phone")
          .eq("user_id", userId).order("created_at", { ascending: false })
          .order("id", { ascending: false }).limit(20).abortSignal(controller.signal);
        if (error) return;
        for (const order of data ?? []) {
          const phone = normalizeShoppingPhone(order.customer_phone);
          if (!phone) continue;
          checkouts.set(userId, {
            name: contactText(order.customer_name, 200),
            email: contactText(order.customer_email, 320), phone,
          });
          break;
        }
      } catch { /* Unavailable checkout storage leaves the other sources usable. */ }
    }),
    ...(enquiryIds.length ? [(async () => {
      try {
        const { data, error } = await db.from("website_contact_enquiries")
          .select("id,name,mobile,email").in("id", enquiryIds)
          .limit(PAGE_SIZE).abortSignal(controller.signal);
        if (error) return;
        for (const enquiry of data ?? []) enquiries.set(enquiry.id, {
          name: contactText(enquiry.name, 200), email: contactText(enquiry.email, 320),
          phone: normalizeShoppingPhone(enquiry.mobile),
        });
      } catch { /* A deleted enquiry or service outage does not hide activity. */ }
    })()] : []),
  ];
  await Promise.race([
    Promise.all(reads),
    new Promise<void>((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve(); }, 6000);
    }),
  ]);
  if (timer) clearTimeout(timer);
  return (row: SessionRow) => {
    const enquiry = row.contact_enquiry_id ? enquiries.get(row.contact_enquiry_id) : undefined;
    const account = row.user_id ? users.get(row.user_id) : undefined;
    const checkout = row.user_id ? checkouts.get(row.user_id) : undefined;
    const phoneSource: ShoppingSession["phoneSource"] = enquiry?.phone ? "enquiry"
      : account?.phone ? "account" : checkout?.phone ? "checkout" : null;
    return {
      customerName: enquiry?.name ?? account?.name ?? checkout?.name ?? null,
      customerEmail: enquiry?.email ?? account?.email ?? checkout?.email ?? null,
      customerPhone: enquiry?.phone ?? account?.phone ?? checkout?.phone ?? null,
      phoneSource,
    };
  };
}

export async function listShoppingActivity(
  value?: string | null,
): Promise<ShoppingActivityPage> {
  await requireAdmin();
  const after = cursor(value);
  const db = getSupabaseAdminClient();
  let query = db
    .from("website_shopping_sessions")
    .select(SESSION_COLUMNS)
    .gte("updated_at", new Date(Date.now() - 90 * 86400_000).toISOString())
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (after)
    query = query.or(
      `updated_at.lt.${after.time},and(updated_at.eq.${after.time},id.lt.${after.id})`,
    );
  const { data, error } = await query;
  if (error) storageError(error);
  const rows = (data ?? []) as SessionRow[];
  const page = rows.slice(0, PAGE_SIZE);
  const [product, contact] = await Promise.all([
    productsFor(
      page.flatMap((row) => [
        ...row.cart.map((item) => item.slug),
        ...row.wishlist,
      ]),
    ),
    contactsFor(page, db),
  ]);
  const sessions: ShoppingSession[] = page.map((row) => ({
    id: row.id,
    visitorLabel: `${row.user_id ? "Customer" : "Guest"} ${row.id.slice(0, 8)}`,
    userId: row.user_id,
    ...contact(row),
    cart: row.cart.map((item) => ({
      ...product(item.slug),
      quantity: item.quantity,
    })),
    wishlist: row.wishlist.map(product),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  const last = page.at(-1);
  return {
    sessions,
    nextCursor:
      rows.length > PAGE_SIZE && last
        ? nextCursor({ id: last.id, time: last.updated_at })
        : null,
  };
}

export async function readShoppingHistory(
  id: string,
  value?: string | null,
): Promise<ShoppingHistoryPage> {
  await requireAdmin();
  if (!UUID.test(id))
    throw new ShoppingActivityError("Shopping session not found.", 404);
  const after = cursor(value);
  const db = getSupabaseAdminClient();
  const cutoff = new Date(Date.now() - 90 * 86400_000).toISOString();
  const { data: session, error: sessionError } = await db
    .from("website_shopping_sessions")
    .select("id")
    .eq("id", id)
    .gte("updated_at", cutoff)
    .maybeSingle();
  if (sessionError) storageError(sessionError);
  if (!session)
    throw new ShoppingActivityError("Shopping session not found.", 404);
  let query = db
    .from("website_shopping_events")
    .select("id,changes,created_at")
    .eq("session_id", id)
    .neq("changes", "[]")
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (after)
    query = query.or(
      `created_at.lt.${after.time},and(created_at.eq.${after.time},id.lt.${after.id})`,
    );
  const { data, error } = await query;
  if (error) storageError(error);
  const rows = (data ?? []) as EventRow[];
  const page = rows.slice(0, PAGE_SIZE);
  const product = await productsFor(
    page.flatMap((row) => row.changes.map((change) => change.slug)),
  );
  const last = page.at(-1);
  return {
    events: page.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      changes: row.changes.map((change) => ({
        ...change,
        name: product(change.slug).name,
      })),
    })),
    nextCursor:
      rows.length > PAGE_SIZE && last
        ? nextCursor({ id: last.id, time: last.created_at })
        : null,
  };
}
