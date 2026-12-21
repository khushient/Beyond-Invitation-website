"use client";

import AdminUsersLink from "./AdminUsersLink";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Image from "next/image";
import Link from "next/link";
import {
  BookOpen,
  CircleAlert,
  Heart,
  LayoutGrid,
  LoaderCircle,
  Mail,
  MessageCircle,
  MessageSquare,
  Network,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShoppingCart,
  UserRound,
} from "lucide-react";
import { BRAND_LOGO } from "@/lib/site-config";
import type {
  ShoppingActivityPage,
  ShoppingChange,
  ShoppingEvent,
  ShoppingHistoryPage,
  ShoppingProduct,
  ShoppingSession,
} from "@/lib/shopping-activity-types";
import workspace from "./ItemDashboard.module.css";
import styles from "./ShoppingActivityDashboard.module.css";

const API = "/api/admin/shopping-activity";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTERNATIONAL_PHONE = /^\+[1-9]\d{7,14}$/;
const PHONE_SOURCES = { enquiry: "Enquiry", account: "Account", checkout: "Checkout" };
const validPhone = (value: string | null): value is string =>
  typeof value === "string" && INTERNATIONAL_PHONE.test(value);
const displayPhone = (value: string) =>
  /^\+91\d{10}$/.test(value)
    ? `${value.slice(0, 3)} ${value.slice(3, 8)} ${value.slice(8)}`
    : value;
type LoadError = { message: string };
const date = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
const count = (value: number) => value.toLocaleString("en-IN");
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const nullableText = (value: unknown) =>
  value === null || typeof value === "string";
const validCursor = (value: unknown) =>
  value === null ||
  (typeof value === "string" && value.length > 0 && value.length <= 1024);

function isProduct(value: unknown): value is ShoppingProduct {
  if (!value || typeof value !== "object") return false;
  const item = value as ShoppingProduct;
  return (
    [item.slug, item.name, item.itemCode].every(
      (value) => typeof value === "string",
    ) &&
    nullableText(item.image) &&
    (item.price === null ||
      (typeof item.price === "number" &&
        Number.isFinite(item.price) &&
        item.price >= 0)) &&
    typeof item.available === "boolean"
  );
}
function isSession(value: unknown): value is ShoppingSession {
  if (!value || typeof value !== "object") return false;
  const item = value as ShoppingSession;
  return (
    typeof item.id === "string" &&
    UUID.test(item.id) &&
    typeof item.visitorLabel === "string" &&
    nullableText(item.userId) &&
    nullableText(item.customerName) &&
    nullableText(item.customerEmail) &&
    nullableText(item.customerPhone) &&
    (item.phoneSource === null ||
      ["enquiry", "account", "checkout"].includes(item.phoneSource)) &&
    validDate(item.createdAt) &&
    validDate(item.updatedAt) &&
    Array.isArray(item.cart) &&
    item.cart.every(
      (product) =>
        isProduct(product) &&
        Number.isSafeInteger(product.quantity) &&
        product.quantity > 0,
    ) &&
    Array.isArray(item.wishlist) &&
    item.wishlist.every(isProduct)
  );
}
function isEvent(value: unknown): value is ShoppingEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as ShoppingEvent;
  const kinds: ShoppingChange["kind"][] = [
    "cart_present",
    "cart_added",
    "cart_removed",
    "cart_quantity",
    "wishlist_present",
    "wishlist_added",
    "wishlist_removed",
  ];
  return (
    typeof event.id === "string" &&
    UUID.test(event.id) &&
    validDate(event.createdAt) &&
    Array.isArray(event.changes) &&
    event.changes.every(
      (change) =>
        change &&
        kinds.includes(change.kind) &&
        typeof change.slug === "string" &&
        typeof change.name === "string" &&
        Number.isSafeInteger(change.quantity) &&
        change.quantity >= 0 &&
        Number.isSafeInteger(change.previousQuantity) &&
        change.previousQuantity >= 0,
    )
  );
}
function responseError(result: unknown): LoadError {
  const error =
    result && typeof result === "object"
      ? (result as { error?: unknown }).error
      : null;
  return {
    message:
      typeof error === "string" && error.trim() && error.length <= 1000
        ? error
        : "Shopping activity could not be loaded. Please try again.",
  };
}

function ActivityShell({ children }: { children: ReactNode }) {
  return (
    <div className={workspace.app}>
      <aside className={workspace.sidebar}>
        <Link href="/admin" className={workspace.brand}>
          <Image
            src={BRAND_LOGO.src}
            alt=""
            width={56}
            height={42}
            className={workspace.brandMark}
          />
          <span>
            Beyond Invitation<small>Admin workspace</small>
          </span>
        </Link>
        <nav aria-label="Admin workspace" className={styles.navigation}>
          <Link href="/admin" className={workspace.navButton}>
            <LayoutGrid size={18} aria-hidden="true" />
            All items
          </Link>
          <Link href="/admin/blogs" className={workspace.navButton}>
            <BookOpen size={18} aria-hidden="true" />
            Blogs
          </Link>
          <Link href="/admin/orders" className={workspace.navButton}>
            <Package size={18} aria-hidden="true" />
            Orders
          </Link>
          <Link href="/admin/order-help" className={workspace.navButton}>
            <MessageSquare size={18} aria-hidden="true" />
            Order help
          </Link>
          <Link href="/admin/contact-enquiries" className={workspace.navButton}>
            <Mail size={18} aria-hidden="true" />
            Contact enquiries
          </Link>
          <Link
            href="/admin/shopping-activity"
            className={workspace.navActive}
            aria-current="page"
          >
            <ShoppingCart size={18} aria-hidden="true" />
            Shopping activity
          </Link>
          <AdminUsersLink />
          <Link
            href="/admin/channels/google-merchant"
            className={workspace.navButton}
          >
            <Network size={18} aria-hidden="true" />
            Google Merchant Center
          </Link>
        </nav>
      </aside>
      <div className={workspace.workspace}>
        <header className={workspace.topbar}>
          <span>
            Workspace <span className={workspace.slash}>/</span>{" "}
            <strong>Shopping activity</strong>
          </span>
        </header>
        <main className={`${workspace.content} ${styles.content}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

function ErrorNotice({
  error,
  retry,
  busy,
  stale = false,
}: {
  error: LoadError;
  retry: () => void;
  busy: boolean;
  stale?: boolean;
}) {
  return (
    <div className={styles.error} role="alert">
      <CircleAlert size={19} aria-hidden="true" />
      <div>
        <p>{error.message}</p>
        {stale && <small>Showing previously loaded activity.</small>}
      </div>
      <button type="button" disabled={busy} onClick={retry}>
        Retry
      </button>
    </div>
  );
}

function ProductThumbnail({ product }: { product: ShoppingProduct }) {
  const [failed, setFailed] = useState(false);
  let src: string | null = null;
  try {
    if (product.image?.startsWith("/") && !product.image.startsWith("//"))
      src = product.image;
    else if (product.image) {
      const url = new URL(product.image);
      if (
        ["https:", "http:"].includes(url.protocol) &&
        !url.username &&
        !url.password
      )
        src = url.href;
    }
  } catch {
    /* Show a neutral placeholder for unavailable images. */
  }
  return src && !failed ? (
    <Image
      src={src}
      alt=""
      width={52}
      height={60}
      unoptimized
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={styles.thumbnail}
    />
  ) : (
    <span className={styles.thumbnailFallback}>
      <Package size={21} aria-hidden="true" />
    </span>
  );
}

function ProductName({ product }: { product: ShoppingProduct }) {
  return (
    <div className={styles.productName}>
      {product.available ? (
        <Link
          href={`/products/${encodeURIComponent(product.slug)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {product.name}
        </Link>
      ) : (
        <span>{product.name}</span>
      )}
      {product.itemCode && <small>{product.itemCode}</small>}
      {!product.available && <small>Product details unavailable</small>}
    </div>
  );
}

function changeLabel(change: ShoppingChange) {
  switch (change.kind) {
    case "cart_present":
      return `Already in cart when tracking started · ${count(change.quantity)} units`;
    case "cart_added":
      return `Added to cart · ${count(change.quantity)} units`;
    case "cart_removed":
      return `Removed from cart · ${count(change.previousQuantity)} units`;
    case "cart_quantity":
      return `Cart quantity changed · ${count(change.previousQuantity)} → ${count(change.quantity)}`;
    case "wishlist_present":
      return "Already saved when tracking started";
    case "wishlist_added":
      return "Added to wishlist";
    case "wishlist_removed":
      return "Removed from wishlist";
  }
}

function ActivityHistory({
  session,
}: {
  session: ShoppingSession;
}) {
  const [events, setEvents] = useState<ShoppingEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (cursor?: string) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const timeout = setTimeout(() => controller.abort(), 25_000);
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `${API}/${encodeURIComponent(session.id)}${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`,
          {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          },
        );
        const result: unknown = await response.json().catch(() => null);
        if (active.current !== controller || controller.signal.aborted) return;
        if (!response.ok) {
          setError(responseError(result));
          return;
        }
        const page = result as ShoppingHistoryPage | null;
        if (
          !page ||
          !Array.isArray(page.events) ||
          !page.events.every(isEvent) ||
          !validCursor(page.nextCursor)
        )
          throw new Error(
            "The activity history could not be read. Please try again.",
          );
        setEvents((current) => {
          const combined = new Map(
            (cursor ? current : []).map((event) => [event.id, event]),
          );
          page.events.forEach((event) => combined.set(event.id, event));
          return [...combined.values()].sort(
            (a, b) =>
              Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
              b.id.localeCompare(a.id),
          );
        });
        setNextCursor(page.nextCursor);
      } catch (caught) {
        if (active.current === controller)
          setError({
            message: controller.signal.aborted
              ? "Activity history took too long to load. Please retry."
              : caught instanceof Error
                ? caught.message
                : "Activity history could not be loaded.",
          });
      } finally {
        clearTimeout(timeout);
        if (active.current === controller) {
          active.current = null;
          setLoading(false);
        }
      }
    },
    [session.id],
  );

  useEffect(() => {
    void load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [load, session.updatedAt]);

  return (
    <section
      className={styles.section}
      aria-labelledby={`history-${session.id}`}
    >
      <div className={styles.sectionHeading}>
        <h3 id={`history-${session.id}`}>Recent changes</h3>
        <span>Times in IST</span>
      </div>
      {error && (
        <ErrorNotice
          error={error}
          busy={loading}
          retry={() => void load()}
          stale={events.length > 0}
        />
      )}
      {loading && !events.length ? (
        <p className={styles.inlineEmpty} role="status">
          Loading activity history…
        </p>
      ) : !events.length ? (
        <p className={styles.inlineEmpty}>
          {error
            ? "Activity history is unavailable."
            : "No recorded changes for this visitor."}
        </p>
      ) : (
        <ol className={styles.history}>
          {events.map((event) => (
            <li key={event.id}>
              <time dateTime={event.createdAt}>{date(event.createdAt)}</time>
              <ul>
                {event.changes.map((change, index) => (
                  <li key={`${change.kind}:${change.slug}:${index}`}>
                    <strong>{change.name}</strong>
                    <span>{changeLabel(change)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {nextCursor && (
        <button
          type="button"
          className={styles.loadMore}
          disabled={loading}
          onClick={() => void load(nextCursor)}
        >
          {loading ? "Loading…" : "Load older changes"}
        </button>
      )}
    </section>
  );
}

function VisitorDetails({
  session,
}: {
  session: ShoppingSession;
}) {
  const phone = validPhone(session.customerPhone) ? session.customerPhone : null;
  const knownTotal = session.cart.every((item) => item.price !== null);
  const total = session.cart.reduce(
    (sum, item) => sum + (item.price ?? 0) * item.quantity,
    0,
  );
  return (
    <section className={styles.details} aria-label="Selected visitor activity">
      <div className={styles.detailHeading}>
        <div>
          <h2>
            {session.customerName ||
              session.customerEmail ||
              session.visitorLabel}
          </h2>
          {session.customerName && session.customerEmail && (
            <p>{session.customerEmail}</p>
          )}
          {session.userId && <small>{session.visitorLabel}</small>}
        </div>
        <span className={styles.badge}>
          {session.userId ? "Signed in" : "Guest"}
        </span>
      </div>
      <div className={styles.contact} aria-label="Visitor phone contact">
        {phone ? (
          <>
            <div className={styles.contactInfo}>
              <strong>{displayPhone(phone)}</strong>
              {session.phoneSource && <span>{PHONE_SOURCES[session.phoneSource]}</span>}
            </div>
            <div className={styles.contactActions}>
              <a href={`tel:${phone}`}>
                <Phone size={15} aria-hidden="true" />
                Call
              </a>
              <a href={`https://wa.me/${phone.slice(1)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={15} aria-hidden="true" />
                WhatsApp
              </a>
            </div>
          </>
        ) : (
          <span className={styles.missingPhone}>
            {session.customerPhone ? "Phone unavailable" : "Phone not provided"}
          </span>
        )}
      </div>
      <div className={styles.observation}>
        <strong>Latest reported contents</strong>
        <time dateTime={session.updatedAt}>{date(session.updatedAt)} IST</time>
      </div>
      <section
        className={styles.section}
        aria-labelledby={`cart-${session.id}`}
      >
        <div className={styles.sectionHeading}>
          <h3 id={`cart-${session.id}`}>
            <ShoppingCart size={18} aria-hidden="true" />
            Cart <span>{count(session.cart.length)}</span>
          </h3>
          <span>
            {count(session.cart.reduce((sum, item) => sum + item.quantity, 0))}{" "}
            units
          </span>
        </div>
        {!session.cart.length ? (
          <p className={styles.inlineEmpty}>
            No items in the latest reported cart.
          </p>
        ) : (
          <>
            <ul className={styles.products}>
              {session.cart.map((product) => (
                <li key={product.slug}>
                  <ProductThumbnail product={product} />
                  <ProductName product={product} />
                  <div className={styles.linePrice}>
                    <strong>Qty {count(product.quantity)}</strong>
                    <span>
                      {product.price === null
                        ? "Price unavailable"
                        : `${money(product.price)} each`}
                    </span>
                    <b>
                      {product.price === null
                        ? "—"
                        : money(product.price * product.quantity)}
                    </b>
                  </div>
                </li>
              ))}
            </ul>
            <div className={styles.subtotal}>
              <span>Catalogue subtotal</span>
              <strong>
                {knownTotal && Number.isFinite(total)
                  ? money(total)
                  : "Unavailable"}
              </strong>
            </div>
            <p className={styles.caption}>
              Current catalogue prices, excluding shipping. Prices may differ
              from those shown when items were added.
            </p>
          </>
        )}
      </section>
      <section
        className={styles.section}
        aria-labelledby={`wishlist-${session.id}`}
      >
        <div className={styles.sectionHeading}>
          <h3 id={`wishlist-${session.id}`}>
            <Heart size={18} aria-hidden="true" />
            Wishlist <span>{count(session.wishlist.length)}</span>
          </h3>
        </div>
        {!session.wishlist.length ? (
          <p className={styles.inlineEmpty}>
            No items in the latest reported wishlist.
          </p>
        ) : (
          <ul className={styles.products}>
            {session.wishlist.map((product) => (
              <li key={product.slug}>
                <ProductThumbnail product={product} />
                <ProductName product={product} />
                <span className={styles.savedPrice}>
                  {product.price === null
                    ? "Price unavailable"
                    : money(product.price)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ActivityHistory key={session.id} session={session} />
    </section>
  );
}

export default function ShoppingActivityDashboard() {
  const [sessions, setSessions] = useState<ShoppingSession[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const active = useRef<AbortController | null>(null);

  const load = useCallback(
    async (cursor?: string) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const timeout = setTimeout(() => controller.abort(), 25_000);
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `${API}${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`,
          {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          },
        );
        const result: unknown = await response.json().catch(() => null);
        if (active.current !== controller || controller.signal.aborted) return;
        if (!response.ok) {
          setError(responseError(result));
          return;
        }
        const page = result as ShoppingActivityPage | null;
        if (
          !page ||
          !Array.isArray(page.sessions) ||
          !page.sessions.every(isSession) ||
          !validCursor(page.nextCursor)
        )
          throw new Error(
            "Shopping activity could not be read. Please try again.",
          );
        setSessions((current) => {
          const combined = new Map(
            (cursor ? current : []).map((session) => [session.id, session]),
          );
          page.sessions.forEach((session) => combined.set(session.id, session));
          return [...combined.values()].sort(
            (a, b) =>
              Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
              b.id.localeCompare(a.id),
          );
        });
        setSelectedId((current) =>
          current &&
          (cursor || page.sessions.some((session) => session.id === current))
            ? current
            : (page.sessions[0]?.id ?? null),
        );
        setNextCursor(page.nextCursor);
      } catch (caught) {
        if (active.current === controller)
          setError({
            message: controller.signal.aborted
              ? "Shopping activity took too long to load. Please retry."
              : caught instanceof Error
                ? caught.message
                : "Shopping activity could not be loaded.",
          });
      } finally {
        clearTimeout(timeout);
        if (active.current === controller) {
          active.current = null;
          setLoading(false);
        }
      }
    },
    [],
  );
  useEffect(() => {
    void load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const phoneNeedle = /^[+\d\s().-]+$/.test(needle) ? needle.replace(/\D/g, "") : "";
    return sessions.filter(
      (session) =>
        (filter === "all" ||
          (filter === "cart"
            ? session.cart.length > 0
            : session.wishlist.length > 0)) &&
        (!needle ||
          [
            session.visitorLabel,
            session.customerName,
            session.customerEmail,
            session.customerPhone,
            ...session.cart.flatMap((item) => [
              item.name,
              item.itemCode,
              item.slug,
            ]),
            ...session.wishlist.flatMap((item) => [
              item.name,
              item.itemCode,
              item.slug,
            ]),
          ].some((value) => value?.toLowerCase().includes(needle)) ||
          (phoneNeedle.length > 0 &&
            validPhone(session.customerPhone) &&
            session.customerPhone.includes(phoneNeedle))),
    );
  }, [sessions, filter, search]);
  const selected =
    filtered.find((session) => session.id === selectedId) ?? filtered[0];

  return (
    <ActivityShell>
      <div className={styles.heading}>
        <h1>Shopping activity</h1>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw
            size={17}
            aria-hidden="true"
            className={loading ? styles.spin : undefined}
          />
          Refresh
        </button>
      </div>
      <p className={styles.scope}>
        Activity is recorded after visitors accept optional cookies. Contact
        details appear when provided. Earlier browser activity is not available.
      </p>
      {error && (
        <ErrorNotice
          error={error}
          busy={loading}
          retry={() => void load()}
          stale={sessions.length > 0}
        />
      )}
      <>
          <dl className={styles.stats} aria-label="Loaded activity counts">
            <div>
              <dt>Visitor records loaded</dt>
              <dd>{count(sessions.length)}</dd>
            </div>
            <div>
              <dt>Cart units loaded</dt>
              <dd>
                {count(
                  sessions.reduce(
                    (sum, session) =>
                      sum +
                      session.cart.reduce(
                        (sum, item) => sum + item.quantity,
                        0,
                      ),
                    0,
                  ),
                )}
              </dd>
            </div>
            <div>
              <dt>Wishlist items loaded</dt>
              <dd>
                {count(
                  sessions.reduce(
                    (sum, session) => sum + session.wishlist.length,
                    0,
                  ),
                )}
              </dd>
            </div>
          </dl>
          <div className={styles.toolbar}>
            <label className={styles.search}>
              <Search size={18} aria-hidden="true" />
              <input
                aria-label="Search loaded visitors and products"
                placeholder="Search name, phone, product or design code"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className={styles.filter}>
              Contents
              <select
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All visitors</option>
                <option value="cart">With cart items</option>
                <option value="wishlist">With wishlist items</option>
              </select>
            </label>
          </div>
          <p className={styles.caption}>
            Search, filters and counts apply to loaded records. A customer may
            have a separate record for each browser.
          </p>
          {loading && !sessions.length ? (
            <div className={styles.empty} role="status">
              <LoaderCircle
                size={24}
                className={styles.spin}
                aria-hidden="true"
              />
              <p>Loading shopping activity…</p>
            </div>
          ) : !sessions.length ? (
            <div className={styles.empty}>
              <ShoppingCart size={28} aria-hidden="true" />
              <h2>
                {error ? "Activity unavailable" : "No shopping activity yet"}
              </h2>
              <p>
                {error
                  ? "Resolve the error above, then refresh."
                  : "Cart and wishlist contents will appear here after a visitor accepts optional cookies and syncs their shopping lists."}
              </p>
            </div>
          ) : (
            <div className={styles.layout}>
              <section
                className={styles.visitors}
                aria-label="Visitor activity"
              >
                <div className={styles.listHeading}>
                  <h2>Visitors</h2>
                  <span>{count(filtered.length)} shown</span>
                </div>
                {!filtered.length && (
                  <p className={styles.inlineEmpty}>
                    No loaded visitors match your search or filter.
                  </p>
                )}
                <ul>
                  {filtered.map((session) => (
                    <li key={session.id}>
                      <button
                        type="button"
                        className={
                          session.id === selected?.id
                            ? styles.visitorActive
                            : styles.visitor
                        }
                        aria-pressed={session.id === selected?.id}
                        onClick={() => setSelectedId(session.id)}
                      >
                        <span className={styles.visitorTop}>
                          <UserRound size={17} aria-hidden="true" />
                          <strong>
                            {session.customerName ||
                              session.customerEmail ||
                              session.visitorLabel}
                          </strong>
                          <span>{session.userId ? "Signed in" : "Guest"}</span>
                        </span>
                        {session.customerName && session.customerEmail && (
                          <span className={styles.visitorEmail}>
                            {session.customerEmail}
                          </span>
                        )}
                        {validPhone(session.customerPhone) && (
                          <span className={styles.visitorEmail}>
                            {displayPhone(session.customerPhone)}
                          </span>
                        )}
                        <span className={styles.visitorCounts}>
                          <span>
                            <ShoppingCart size={14} aria-hidden="true" />
                            {count(session.cart.length)} designs
                          </span>
                          <span>
                            <Heart size={14} aria-hidden="true" />
                            {count(session.wishlist.length)} saved
                          </span>
                        </span>
                        <time dateTime={session.updatedAt}>
                          {date(session.updatedAt)} IST
                        </time>
                      </button>
                    </li>
                  ))}
                </ul>
                {nextCursor && (
                  <button
                    type="button"
                    className={styles.loadMore}
                    disabled={loading}
                    onClick={() => void load(nextCursor)}
                  >
                    {loading ? "Loading…" : "Load more visitors"}
                  </button>
                )}
              </section>
              {selected ? (
                <VisitorDetails session={selected} />
              ) : (
                <div className={styles.empty}>
                  <p>Select a visitor to view their shopping lists.</p>
                </div>
              )}
            </div>
          )}
      </>
    </ActivityShell>
  );
}
