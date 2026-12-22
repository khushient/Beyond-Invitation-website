"use client";

import AdminUsersLink from "./AdminUsersLink";
import ContactEnquiriesSummary from "./ContactEnquiriesSummary";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { BRAND_LOGO } from "@/lib/site-config";
import { BookOpen, CircleAlert, Inbox, LayoutGrid, LoaderCircle, Mail, MessageSquare, Network, Package, RefreshCw, Search, ShoppingCart } from "lucide-react";
import EnquiryLeadManagement, { LeadBadge } from "./EnquiryLeadManagement";
import { isLead, leadFilters, matchesStatus, requirements, statuses, type LeadFilter, type Lead } from "@/lib/enquiry-leads";
import type { AdminEnquiry, ContactEnquiryPage } from "@/lib/contact-enquiry-types";
import { readContactEnquirySummary, type ContactEnquirySummary } from "@/lib/contact-enquiry-summary";
import { DESIGN_CONSULTATION_REQUIREMENT } from "@/lib/design-consultation";
import workspace from "./ItemDashboard.module.css";
import shared from "./OrderShipping.module.css";
import styles from "./ContactEnquiriesDashboard.module.css";

const NOT_PROVIDED = "Not provided";
const amount = (value: number | null) => value === null ? NOT_PROVIDED
  : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const requirementLabel = (value: string) => value === "Sagun Envelopes" ? "Shagun envelopes" : value;

function submittedDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(value));
}

function eventDate(value: string) {
  // An event date is a calendar date, not a timestamp in the viewer's timezone.
  if (!value) return NOT_PROVIDED;
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(`${value}T00:00:00Z`));
}

function isEnquiry(value: unknown): value is AdminEnquiry {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return isLead(item.lead) && ["id", "name", "mobile", "email", "source", "requirement", "subRequirement", "eventDate", "message", "createdAt"]
    .every((key) => typeof item[key] === "string") &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id as string) &&
    Number.isFinite(Date.parse(item.createdAt as string)) &&
    (item.eventDate === "" || (/^\d{4}-\d{2}-\d{2}$/.test(item.eventDate as string) && Number.isFinite(Date.parse(`${item.eventDate}T00:00:00Z`)))) &&
    ["quantity", "budgetPerUnit", "totalBudget"].every((key) => item[key] === null || (typeof item[key] === "number" && Number.isFinite(item[key])));
}

function EnquiriesShell({ children }: { children: ReactNode }) {
  return <div className={workspace.app}>
    <aside className={workspace.sidebar}>
      <Link href="/admin" className={workspace.brand}>
        <Image src={BRAND_LOGO.src} alt="" width={56} height={42} className={workspace.brandMark} />
        <span>Beyond Invitation<small>ADMIN WORKSPACE</small></span>
      </Link>
      <div className={workspace.sidebarLabel}>WORKSPACE</div>
      <Link href="/admin" className={workspace.navButton}><LayoutGrid size={18} aria-hidden="true" />All items</Link>
      <Link href="/admin/blogs" className={workspace.navButton}><BookOpen size={18} aria-hidden="true" />Blogs</Link>
      <Link href="/admin/orders" className={workspace.navButton}><Package size={18} aria-hidden="true" />Orders</Link>
      <Link href="/admin/order-help" className={workspace.navButton}><MessageSquare size={18} aria-hidden="true" />Order help</Link>
      <Link href="/admin/contact-enquiries" className={workspace.navActive} aria-current="page"><Mail size={18} aria-hidden="true" />Contact enquiries</Link>
      <Link href="/admin/shopping-activity" className={workspace.navButton}><ShoppingCart size={18} aria-hidden="true" />Shopping activity</Link>
      <AdminUsersLink />
      <div className={workspace.sidebarLabel}>CHANNEL MANAGEMENT</div>
      <Link href="/admin/channels/google-merchant" className={workspace.navButton}><Network size={18} aria-hidden="true" />Google Merchant Center</Link>
      <div className={workspace.sidebarNote}><Inbox size={19} aria-hidden="true" /><p>Every enquiry,<br />with the details that matter.</p></div>
      <div className={workspace.adminLabel}>ADMIN WORKSPACE <span>/admin</span></div>
    </aside>
    <div className={workspace.workspace}>
      <header className={workspace.topbar}>
        <span>Workspace <span className={workspace.slash}>/</span> <strong>Contact enquiries</strong></span>
        <Link href="/contact" className={shared.accountLink}>View contact page</Link>
      </header>
      <main className={`${workspace.content} ${shared.content}`}>{children}</main>
    </div>
  </div>;
}

function EnquiryDetails({ enquiry, children }: { enquiry: AdminEnquiry; children: ReactNode }) {
  const isConsultation = enquiry.requirement === DESIGN_CONSULTATION_REQUIREMENT;
  const phone = enquiry.mobile.replace(/[\s()-]/g, "");
  const phoneHref = /^[6-9]\d{9}$/.test(phone) ? `tel:+91${phone}` : /^\+?\d{7,15}$/.test(phone) ? `tel:${phone}` : null;
  const emailHref = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enquiry.email) ? `mailto:${encodeURIComponent(enquiry.email)}` : null;
  return <section className={shared.detail} aria-label="Selected enquiry details">
    <div className={shared.detailHeading}>
      <div><span className={shared.eyebrow}>{isConsultation ? "DESIGN CONSULTATION REQUEST" : "CONTACT FORM SUBMISSION"}</span><h2>{enquiry.name}</h2></div>
      <span className={`${shared.badge} ${shared.neutral}`}>{requirementLabel(enquiry.requirement)}</span>
    </div>
    {children}
    <dl className={`${shared.orderMeta} ${styles.metadata}`}>
      <div><dt>Name</dt><dd>{enquiry.name}</dd></div>
      <div><dt>Mobile number</dt><dd>{phoneHref ? <a href={phoneHref}>{enquiry.mobile}</a> : enquiry.mobile || NOT_PROVIDED}</dd></div>
      <div><dt>Email</dt><dd>{emailHref ? <a href={emailHref}>{enquiry.email}</a> : enquiry.email || NOT_PROVIDED}</dd></div>
      <div><dt>Submitted at (IST)</dt><dd><time dateTime={enquiry.createdAt}>{submittedDate(enquiry.createdAt)}</time></dd></div>
      <div><dt>Source</dt><dd>{enquiry.source || NOT_PROVIDED}</dd></div>
      <div><dt>Enquiry ID</dt><dd>{enquiry.id}</dd></div>
    </dl>
    {!isConsultation && <dl className={`${shared.orderMeta} ${styles.metadata}`}>
      <div><dt>Requirement</dt><dd>{requirementLabel(enquiry.requirement) || NOT_PROVIDED}</dd></div>
      <div><dt>Card type / sub-requirement</dt><dd>{enquiry.subRequirement || NOT_PROVIDED}</dd></div>
      <div><dt>Quantity</dt><dd>{enquiry.quantity === null ? NOT_PROVIDED : enquiry.quantity.toLocaleString("en-IN")}</dd></div>
      <div><dt>Event date</dt><dd>{enquiry.eventDate ? <time dateTime={enquiry.eventDate}>{eventDate(enquiry.eventDate)}</time> : NOT_PROVIDED}</dd></div>
      <div><dt>Budget per piece</dt><dd>{amount(enquiry.budgetPerUnit)}</dd></div>
      <div><dt>Total budget</dt><dd>{amount(enquiry.totalBudget)}</dd></div>
    </dl>}
    <div className={styles.messageSection}>
      <h3>{isConsultation ? "Consultation and product details" : "Message and design details"}</h3>
      <p className={styles.message}>{enquiry.message || NOT_PROVIDED}</p>
    </div>
  </section>;
}

// Each resource has its own in-flight request, timeout and retry state.
function useEnquiryRequest(
  path: string,
  accept: (data: unknown, cursor?: string) => void,
) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);

  const load = useCallback(
    async (cursor?: string) => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      const timeout = setTimeout(() => {
        if (active.current !== controller) return;
        active.current = null;
        controller.abort();
        setError("Enquiries took too long to load. Please try again.");
        setLoading(false);
      }, 30_000);
      setLoading(true);
      setError("");
      try {
        const query = cursor ? `${path.includes("?") ? "&" : "?"}${new URLSearchParams({ cursor })}` : "";
        const response = await fetch(path + query, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (active.current !== controller) return;
        const result = await response.json();
        if (active.current !== controller) return;
        if (!response.ok)
          throw new Error(
            typeof result?.error === "string" && result.error.length <= 500
              ? result.error
              : "Enquiries could not be loaded. Please try again.",
          );
        accept(result, cursor);
      } catch (caught) {
        if (active.current !== controller) return;
        setError(
          caught instanceof Error && caught.message
            ? caught.message
            : "Enquiries could not be loaded.",
        );
      } finally {
        clearTimeout(timeout);
        if (active.current === controller) {
          active.current = null;
          setLoading(false);
        }
      }
    },
    [path, accept],
  );

  useEffect(() => {
    // Let a Strict Mode setup/cleanup pair finish before starting network I/O.
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) void load();
    });
    return () => {
      disposed = true;
      active.current?.abort();
      active.current = null;
    };
  }, [load]);
  return { loading, error, load };
}

export default function ContactEnquiriesDashboard() {
  const [enquiries, setEnquiries] = useState<AdminEnquiry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [requirement, setRequirement] = useState("all");
  const [summary, setSummary] = useState<ContactEnquirySummary | null>(null);

  const [status, setStatus] = useState<LeadFilter>("all");
  const [term, setTerm] = useState("");
  const [total, setTotal] = useState(0);
  const [loadedPath, setLoadedPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (search.trim() === term) return;
    const timer = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search, term]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const params = new URLSearchParams();
  if (term) params.set("q", term);
  if (requirement !== "all") params.set("requirement", requirement);
  if (status !== "all") params.set("status", status);
  const path = "/api/admin/contact-enquiries" + (params.size ? "?" + params : "");
  const filtered = !!(search || requirement !== "all" || status !== "all");
  const searching = search.trim() !== term;
  const acceptPage = useCallback((data: unknown, cursor?: string) => {
    const result = data as ContactEnquiryPage;
    if (
      !Array.isArray(result?.enquiries) || !Number.isSafeInteger(result.total) || result.total < 0 ||
      !result.enquiries.every(isEnquiry) ||
      !(
        result.nextCursor === null ||
        (typeof result.nextCursor === "string" && result.nextCursor.length > 0)
      )
    ) {
      throw new Error("Enquiries could not be read. Please try again.");
    }
    setLoadedPath(path);
    setTotal(result.total);
    const incoming = result.enquiries;
    setEnquiries((current) => {
      const combined = new Map(
        (cursor ? current : []).map((enquiry) => [enquiry.id, enquiry]),
      );
      incoming.forEach((enquiry) => combined.set(enquiry.id, enquiry));
      return [...combined.values()].sort(
        (a, b) =>
          Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
          b.id.localeCompare(a.id),
      );
    });
    setSelectedId((current) =>
      current && (cursor || incoming.some((enquiry) => enquiry.id === current))
        ? current
        : (incoming[0]?.id ?? null),
    );
    setNextCursor(result.nextCursor);
  }, [path]);
  const acceptSummary = useCallback(
    (data: unknown) => setSummary(readContactEnquirySummary(data)),
    [],
  );
  const { loading, error, load } = useEnquiryRequest(
    path,
    acceptPage,
  );
  const stats = useEnquiryRequest(
    "/api/admin/contact-enquiries/summary",
    acceptSummary,
  );
  const refreshing = loading || stats.loading;
  const visible = loadedPath === path ? enquiries : [];
  const selected = visible.find(enquiry => enquiry.id === selectedId) ?? visible[0];
  function refresh() {
    void load();
    void stats.load();
  }

  function clearFilters() {
    setSearch(""); setTerm(""); setRequirement("all"); setStatus("all");
  }
  function applyLead(lead: Lead, saved: boolean) {
    if (!selected) return;
    const keep = matchesStatus(status, lead.status);
    if (keep) {
      setEnquiries(rows => rows.map(row => row.id === selected.id ? { ...row, lead } : row));
    } else {
      setEnquiries(rows => rows.filter(row => row.id !== selected.id));
      setTotal(current => Math.max(0, current - 1));
      setSelectedId(null);
      // Preserve the loaded pages and their cursor. Refill if the last visible match left the filter.
      if (visible.length === 1 && nextCursor) void load();
    }
    const label = lead.status ? statuses[lead.status] : "Unreviewed";
    setNotice((saved ? "Status saved" : "Latest status loaded") + " · " + label +
      (keep ? "" : ". This lead no longer matches the filter."));
  }

  return <EnquiriesShell>
    <div className={shared.heading}>
      <div><span className={shared.eyebrow}>CUSTOMER ENQUIRIES</span><h1>Contact enquiries</h1><p>Review contact enquiries and design consultation callback requests, including customer notes and product details.</p></div>
      <button type="button" className={`${shared.secondary} shrink-0`} disabled={refreshing || saving || searching} onClick={refresh}><RefreshCw size={17} aria-hidden="true" className={refreshing ? shared.spin : undefined} />Refresh</button>
    </div>
    <ContactEnquiriesSummary summary={summary} loading={stats.loading} failed={!!stats.error} onRetry={() => void stats.load()} />
    {notice && <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-30 mx-auto w-fit max-w-[90vw] rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-900 shadow-md">{notice}</div>}
    {error && <div className={shared.error} role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{error}{visible.length > 0 && <small className={styles.stale}>Showing previously loaded enquiries.</small>}</span><button type="button" disabled={loading || saving} onClick={() => void load()}>Retry</button></div>}
    <div className="mt-6 grid min-w-0 items-end gap-3 sm:grid-cols-2 min-[1100px]:grid-cols-[minmax(0,1fr)_auto_auto]">
      <label className={`${shared.search} sm:col-span-2 min-[1100px]:col-span-1`}>
        <Search size={18} aria-hidden="true" />
        <input aria-label="Search all enquiries" type="search" maxLength={200} disabled={saving} placeholder="Search by name, mobile, email or message"
          value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      <label className={`${shared.modeFilter} !grid min-w-0 !gap-1.5`}>Enquiry type
        <select disabled={saving} className="w-full min-w-0" value={requirement} onChange={e => setRequirement(e.target.value)}>
          <option value="all">All enquiries</option>
          {requirements.map(value => <option key={value} value={value}>{requirementLabel(value)}</option>)}
        </select>
      </label>
      <label className={`${shared.modeFilter} !grid min-w-0 !gap-1.5`}>Lead Status
        <select disabled={saving} className="w-full min-w-0" value={status} onChange={e => setStatus(e.target.value as LeadFilter)}>
          {Object.entries(leadFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    <div className="my-3 flex min-h-9 flex-wrap items-center justify-between gap-x-3 text-sm text-[var(--muted)]">
      <span aria-live="polite">{loadedPath === path && !searching ?
        <><strong className="font-semibold text-[var(--ink)]">{total.toLocaleString("en-IN")} {total === 1 ? "enquiry" : "enquiries"}</strong>
        {visible.length < total && ` · ${visible.length.toLocaleString("en-IN")} loaded`} · Newest first</> : !error && "Searching enquiries…"}</span>
      <button type="button" className="min-h-10 !text-sm !font-semibold text-maroon underline underline-offset-4" onClick={clearFilters} disabled={saving || !filtered}>Clear Filters</button>
    </div>
    {loading && !visible.length ? <div className={shared.empty} role="status"><LoaderCircle size={25} className={shared.spin} aria-hidden="true" /><p>Loading contact enquiries…</p></div>
        : !visible.length ? <div className={shared.empty}><Inbox size={30} aria-hidden="true" /><h2>{error ? "Enquiries are unavailable" : filtered ? "No matching enquiries" : "No enquiries yet"}</h2><p>{error ? "Retry to check for customer enquiries." : filtered ? "Try a different search or clear the filters." : "Contact form submissions and product consultation requests will appear here."}</p></div>
          : <div className={shared.columns}>
            <section className={`${shared.orderList} min-[1101px]:max-h-[max(40rem,80vh)] min-[1101px]:overflow-y-auto min-[1101px]:p-0.5`} aria-label="Customer enquiry list" aria-busy={loading}>
              {visible.map((enquiry) => <button type="button" key={enquiry.id} aria-pressed={selected?.id === enquiry.id}
                disabled={saving} onClick={() => {
                  setSelectedId(enquiry.id);
                  if (window.matchMedia?.("(max-width: 1100px)").matches) {
                    document.querySelector('[aria-label="Selected enquiry details"]')?.scrollIntoView({ block: "start" });
                  }
                }} className={`${shared.orderCard} ${selected?.id === enquiry.id ? shared.selected : ""}`}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <strong className={styles.customerName}>{enquiry.name}</strong>
                  <LeadBadge status={enquiry.lead.status} />
                </span>
                <p className={styles.requirement}>{requirementLabel(enquiry.requirement)}</p>
                <p className={styles.preview}>{enquiry.message || "No message provided"}</p>
                <small className={styles.cardMeta}>{enquiry.mobile}<br /><time dateTime={enquiry.createdAt}>{submittedDate(enquiry.createdAt)} IST</time></small>
              </button>)}
              {nextCursor && <button type="button" className={shared.secondary} disabled={loading || saving || searching} onClick={() => void load(nextCursor)}>{loading ? "Loading…" : "Load more enquiries"}</button>}
            </section>
            {selected ? <EnquiryDetails enquiry={selected}>
              <EnquiryLeadManagement key={selected.id + ":" + selected.lead.version} id={selected.id} name={selected.name}
                lead={selected.lead} disabled={loading || searching} onBusy={setSaving} onChange={applyLead} />
            </EnquiryDetails> : <div className={shared.empty}><Inbox size={26} aria-hidden="true" /><p>Choose an enquiry to view all submitted details.</p></div>}
          </div>}
  </EnquiriesShell>;
}
