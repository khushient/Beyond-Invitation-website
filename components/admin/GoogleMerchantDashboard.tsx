"use client";

import AdminUsersLink from "./AdminUsersLink";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { BRAND_LOGO } from "@/lib/site-config";
import { BookOpen, Download, LayoutGrid, Mail, MessageSquare, Network, Package, RefreshCw, ShoppingCart, SlidersHorizontal, Upload } from "lucide-react";
import type { MerchantProductSnapshot } from "@/lib/channels/core/types";
import type { MerchantDashboardData } from "@/lib/channels/google-merchant/service";
import { productEligibility, summarizeProducts } from "@/lib/channels/google-merchant/mapper";
import { getDraftStatus, getProposedValues, type BulkPreview, type MerchantDraft } from "@/lib/channels/google-merchant/drafts";
import { loadDrafts, saveDrafts } from "@/lib/channels/google-merchant/draft-store";
import { validateSnapshotImport } from "@/lib/channels/google-merchant/snapshot-import";
import { clearRememberedSnapshot, loadRememberedSnapshot, saveRememberedSnapshot } from "@/lib/channels/google-merchant/snapshot-store";
import type { ImportPreview } from "@/lib/channels/google-merchant/transfer";
import { BulkEditor, ChangePreview, ProductEditor } from "./GoogleMerchantEditors";
import workspace from "./ItemDashboard.module.css";
import styles from "./GoogleMerchantDashboard.module.css";

const API = "/api/admin/channels/google-merchant";
const PAGE_SIZE = 20;
const unavailable = "Unavailable";
const naturalOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function date(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return unavailable;
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

function safeUrl(value: string | null) {
  try {
    if (!value) return null;
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function price(product: MerchantProductSnapshot) {
  if (!product.price) return unavailable;
  const number = Number(product.price.amountMicros) / 1_000_000;
  if (!Number.isFinite(number)) return unavailable;
  try { return new Intl.NumberFormat("en-IN", { style: "currency", currency: product.price.currencyCode, maximumFractionDigits: 6 }).format(number); }
  catch { return `${number} ${product.price.currencyCode}`; }
}

function ExternalLink({ value }: { value: string | null }) {
  const href = safeUrl(value);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{value}</a> : <>{value || unavailable}</>;
}

function ProductThumbnail({ product }: { product: MerchantProductSnapshot }) {
  const src = safeUrl(product.imageLink);
  return src ? <Image src={src} alt="" width={48} height={48} unoptimized referrerPolicy="no-referrer" className={styles.thumbnail} /> : <span className={styles.missingThumbnail}>No image</span>;
}

function MerchantShell({ children }: { children: ReactNode }) {
  return <div className={workspace.app}>
    <aside className={workspace.sidebar}>
      <Link href="/admin" className={workspace.brand}><Image src={BRAND_LOGO.src} width={56} height={42} alt="" className={workspace.brandMark} /><span>Beyond Invitation<small>ADMIN WORKSPACE</small></span></Link>
      <div className={workspace.sidebarLabel}>WORKSPACE</div>
      <Link href="/admin" className={workspace.navButton}><LayoutGrid size={18} />All items</Link>
      <Link href="/admin/blogs" className={workspace.navButton}><BookOpen size={18} />Blogs</Link>
      <Link href="/admin/orders" className={workspace.navButton}><Package size={18} />Orders</Link>
      <Link href="/admin/order-help" className={workspace.navButton}><MessageSquare size={18} />Order help</Link>
      <Link href="/admin/contact-enquiries" className={workspace.navButton}><Mail size={18} />Contact enquiries</Link>
      <Link href="/admin/shopping-activity" className={workspace.navButton}><ShoppingCart size={18} aria-hidden="true" />Shopping activity</Link>
      <AdminUsersLink />
      <div className={workspace.sidebarLabel}>CHANNEL MANAGEMENT</div>
      <Link href="/admin/channels/google-merchant" className={workspace.navActive} aria-current="page"><Network size={18} />Google Merchant Center</Link>
      <div className={workspace.adminLabel}>ADMIN WORKSPACE <span>/admin</span></div>
    </aside>
    <div className={workspace.workspace}>
      <header className={workspace.topbar}><span>Channel Management <span className={workspace.slash}>/</span> <strong>Google Merchant Center</strong></span></header>
      <main className={`${workspace.content} ${styles.content}`}>{children}</main>
    </div>
  </div>;
}

function ProductDetails({ product }: { product: MerchantProductSnapshot }) {
  const image = safeUrl(product.imageLink);
  return <section className={styles.detail} aria-label={`Details for ${product.offerId}`}>
    <div className={styles.detailHeading}>
      {image ? <Image src={image} alt={product.title || product.offerId} width={100} height={100} unoptimized referrerPolicy="no-referrer" className={styles.preview} /> : <div className={styles.noImage}>No image</div>}
      <div><span className={styles.eyebrow}>MERCHANT PRODUCT</span><h3>{product.title || "Untitled product"}</h3><p>{product.offerId}</p></div>
    </div>
    <dl className={styles.metadata}>
      <div><dt>Merchant product ID</dt><dd>{product.name}</dd></div>
      <div><dt>Offer ID</dt><dd>{product.offerId}</dd></div>
      <div><dt>Internal product ID</dt><dd>{product.mapping.internalProductId || unavailable}</dd></div>
      <div><dt>Design number</dt><dd>{product.mapping.designNumber || unavailable}</dd></div>
      <div><dt>Mapping</dt><dd>{product.mapping.status}{product.mapping.candidateIds.length > 0 && ` · ${product.mapping.candidateIds.length} candidate(s)`}</dd></div>
      <div><dt>Mapping evidence</dt><dd>{product.mapping.evidence.join("; ") || unavailable}</dd></div>
      <div><dt>Price / currency</dt><dd>{price(product)} / {product.price?.currencyCode || unavailable}</dd></div>
      <div><dt>Availability</dt><dd>{product.availability || unavailable}</dd></div>
      <div><dt>Product type</dt><dd>{product.productTypes.join("; ") || unavailable}</dd></div>
      <div><dt>Google product category</dt><dd>{product.googleProductCategory || unavailable}</dd></div>
      <div><dt>Feed label</dt><dd>{product.feedLabel}</dd></div>
      <div><dt>Content language</dt><dd>{product.contentLanguage}</dd></div>
      <div><dt>Legacy local identity</dt><dd>{product.legacyLocal ? "Yes" : "No"}</dd></div>
      <div><dt>Data source</dt><dd>{product.dataSource || unavailable}</dd></div>
      <div><dt>Last retrieved (IST)</dt><dd>{date(product.retrievedAt)}</dd></div>
      <div><dt>Product URL</dt><dd><ExternalLink value={product.link} /></dd></div>
      <div><dt>Image URL</dt><dd><ExternalLink value={product.imageLink} /></dd></div>
    </dl>
    <h4>Description</h4><p className={styles.description}>{product.description || unavailable}</p>
    <h4>Eligibility by destination and country</h4>
    {product.destinations.length === 0 ? <p>Eligibility unavailable. This does not mean approved.</p> : <div className={styles.tableScroll}><table><thead><tr><th>Destination</th><th>Approved countries</th><th>Disapproved countries</th><th>Pending countries</th></tr></thead><tbody>{product.destinations.map((destination, index) => <tr key={`${destination.reportingContext}:${index}`}><td>{destination.reportingContext}</td><td>{destination.approvedCountries.join(", ") || "None reported"}</td><td>{destination.disapprovedCountries.join(", ") || "None reported"}</td><td>{destination.pendingCountries.join(", ") || "None reported"}</td></tr>)}</tbody></table></div>}
    <h4>Product issues ({product.issues.length})</h4>
    {product.issues.length === 0 ? <p>No issues returned in this snapshot.</p> : <ul className={styles.issues}>{product.issues.map((issue, index) => <li key={`${issue.code}:${index}`}><strong>{issue.code} · {issue.severity}</strong><p>{issue.description}</p><p>{issue.detail}</p><p>Destination: {issue.reportingContext || unavailable} · Countries: {issue.applicableCountries.join(", ") || unavailable} · Attribute: {issue.attribute || unavailable}</p>{issue.documentation && <ExternalLink value={issue.documentation} />}</li>)}</ul>}
    {product.mapping.status === "ambiguous" && <p className={styles.notice}>Manual review required. Candidate IDs: {product.mapping.candidateIds.join(", ")}. No automatic reassignment was made.</p>}
  </section>;
}

type DraftMap = Record<string, MerchantDraft>;
type Column = "image" | "design" | "identity" | "title" | "description" | "price" | "availability" | "category" | "type" | "status" | "issues" | "optimization";
const COLUMN_LABELS: Record<Column, string> = { image: "Image", design: "Design / match", identity: "Merchant product ID", title: "Title", description: "Description", price: "Price", availability: "Availability", category: "Google category", type: "Product type", status: "Approval status", issues: "Issues", optimization: "Optimization" };
const COLUMNS = Object.keys(COLUMN_LABELS) as Column[];

function downloadFile(data: string | Uint8Array, filename: string, type: string) {
  const bytes = typeof data === "string" ? data : new Uint8Array(data);
  const blob = new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function GoogleMerchantDashboard() {
  const [data, setData] = useState<MerchantDashboardData | null>(null);
  const [source, setSource] = useState<"server" | "file">("server");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftsReady, setDraftsReady] = useState(false);
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [status, setStatus] = useState("all");
  const [issues, setIssues] = useState("all");
  const [category, setCategory] = useState("all");
  const [mapping, setMapping] = useState("all");
  const [optimization, setOptimization] = useState("all");
  const [sort, setSort] = useState("title");
  const [direction, setDirection] = useState("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [columns, setColumns] = useState<Column[]>(COLUMNS);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const currentView = useRef<{ data: MerchantDashboardData; source: "server" | "file" } | null>(null);
  const active = useRef<AbortController | null>(null);
  const transferInput = useRef<HTMLInputElement | null>(null);
  const snapshotInput = useRef<HTMLInputElement | null>(null);
  const editorDirty = useRef(false);
  const canLeaveEditor = () => !editorDirty.current || window.confirm("Discard unsaved editor changes? Saved drafts will remain available.");
  const scope = data?.snapshot.account?.accountId ? `${data.mode}:${data.snapshot.account.accountId}` : null;
  const showData = useCallback((value: MerchantDashboardData, origin: "server" | "file") => {
    if (currentView.current?.data === value && currentView.current.source === origin) return;
    currentView.current = { data: value, source: origin };
    setData(value); setSource(origin); setPage(1); setSelected(new Set()); setEditing(null); setImportPreview(null); setBulkOpen(false);
  }, []);
  const load = useCallback(async (retrieve = false, skipRemembered = false) => {
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    const requestController = new AbortController();
    const cancelRequest = () => requestController.abort();
    controller.signal.addEventListener("abort", cancelRequest, { once: true });
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; requestController.abort(); }, retrieve ? 60_000 : 20_000);
    const isCurrent = () => active.current === controller && !controller.signal.aborted;
    setBusy(true); setError(""); setMessage("");
    let result: MerchantDashboardData | null = null;
    let remembered: MerchantDashboardData | null = null;
    let localFinished = skipRemembered;
    let requestError = "";
    let storageError = "";
    const reconcile = () => {
      if (!isCurrent()) return;
      if (result && result.snapshot.products !== null) {
        showData(result, "server"); setError(""); setMessage("");
        return;
      }
      // A refresh also retains a file already open in this tab if browser storage is unavailable.
      if (remembered && currentView.current?.source !== "file") showData(remembered, "file");
      else if (result && localFinished && currentView.current?.source !== "file") showData(result, "server");
      const hasFile = currentView.current?.source === "file";
      if (hasFile) {
        setMessage(`${currentView.current?.data === remembered ? "Restored the last imported retrieval from this browser." : "Showing the imported retrieval already open in this tab."} Google data has not been refreshed; open a newer retrieval file when available.`);
        setError(requestError ? `Configured data could not be refreshed. Showing the imported retrieval instead. ${requestError}` : storageError);
      } else setError([requestError, storageError].filter(Boolean).join(" "));
    };
    try {
      const localRead = skipRemembered ? Promise.resolve() : loadRememberedSnapshot().then(snapshot => {
        if (snapshot) remembered = { mode: "live", retrievalEnabled: false, connectionStatus: "snapshot_available", snapshot };
      }).catch(caught => {
        storageError = caught instanceof Error ? caught.message : "The remembered retrieval file could not be restored. Open your file again.";
      }).finally(() => { localFinished = true; reconcile(); });
      const serverRead = (async () => {
        try {
          const response = await fetch(retrieve ? `${API}/sync` : API, { method: retrieve ? "POST" : "GET", credentials: "same-origin", cache: "no-store", signal: requestController.signal, ...(retrieve ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmRetrieval: true }) } : {}) });
          let body;
          try { body = await response.json(); }
          catch { throw new Error("The server returned an unreadable response."); }
          if (!response.ok) throw new Error(typeof body?.error === "string" && body.error.length < 500 ? body.error : "Merchant information could not be loaded.");
          if (!["disabled", "mock", "live"].includes(body?.mode) || !body.snapshot || !(body.snapshot.products === null || Array.isArray(body.snapshot.products))) throw new Error("Merchant information could not be read.");
          if (timedOut) throw new Error("The request took too long.");
          result = body;
        } catch (caught) {
          requestError = timedOut ? "The request took too long. Try Refresh snapshot again when the server is available." : caught instanceof Error ? caught.message : "Merchant information could not be loaded.";
        } finally { clearTimeout(timeout); reconcile(); }
      })();
      await Promise.all([localRead, serverRead]);
    } finally {
      clearTimeout(timeout); controller.signal.removeEventListener("abort", cancelRequest);
      if (isCurrent()) { active.current = null; setBusy(false); }
    }
  }, [showData]);
  useEffect(() => { void load(); return () => active.current?.abort(); }, [load]);
  useEffect(() => {
    if (editing) document.getElementById("merchant-editor")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    else if (bulkOpen) document.getElementById("merchant-bulk-editor")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [editing, bulkOpen]);
  useEffect(() => {
    let mounted = true; setDraftsReady(false); setDrafts({});
    if (!scope) return;
    loadDrafts(scope).then(values => { if (mounted) { setDrafts(values); setDraftsReady(true); } }).catch(() => { if (mounted) setError("Local draft storage is unavailable. Enable browser storage before editing; no draft has been saved."); });
    return () => { mounted = false; };
  }, [scope]);
  useEffect(() => { setImportPreview(null); }, [drafts]);
  const products = data?.snapshot.products;
  const productsByName = useMemo(() => new Map((products ?? []).map(product => [product.name, product])), [products]);
  const counts = useMemo(() => products == null ? null : summarizeProducts(products), [products]);
  const prepared = useMemo(() => (products ?? []).map(product => {
    const values = getProposedValues(product, drafts[product.name]);
    const searchText = [product.name, product.offerId, values.title, values.description, product.mapping.internalProductId, product.mapping.designNumber, values.googleProductCategory, values.brand].filter(Boolean).join("\n").toLowerCase();
    return { product, values, searchText, draftStatus: getDraftStatus(product, drafts[product.name]) };
  }), [products, drafts]);
  const editedCount = prepared.filter(row => row.draftStatus !== "unchanged").length;
  const categories = useMemo(() => [...new Set(prepared.map(row => row.values.googleProductCategory).filter(Boolean))].sort(), [prepared]);
  const filtered = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    const result = prepared.filter(({ product, values, searchText, draftStatus }) => (!query || searchText.includes(query))
      && (status === "all" || productEligibility(product).includes(status as "approved" | "disapproved" | "pending" | "unknown"))
      && (issues === "all" || (issues === "with" ? product.issues.length > 0 : issues === "errors" ? product.issues.some(issue => issue.severity === "DISAPPROVED") : product.issues.length === 0))
      && (category === "all" || (category === "missing" ? !values.googleProductCategory : values.googleProductCategory === category))
      && (mapping === "all" || product.mapping.status === mapping)
      && (optimization === "all" || (optimization === "edited" ? draftStatus !== "unchanged" : optimization === "review" ? ["invalid", "stale"].includes(draftStatus) : draftStatus === "unchanged")));
    const order = direction === "asc" ? 1 : -1;
    return result.sort((a, b) => {
      let difference: number;
      if (sort === "price") difference = Number(a.product.price?.amountMicros ?? -1) - Number(b.product.price?.amountMicros ?? -1);
      else { const value = (row: typeof a) => sort === "design" ? row.product.mapping.designNumber || row.product.offerId : sort === "category" ? row.values.googleProductCategory : sort === "edited" ? drafts[row.product.name]?.updatedAt || "" : sort === "status" ? productEligibility(row.product).join(",") : row.values.title; difference = naturalOrder.compare(value(a), value(b)); }
      return difference * order || naturalOrder.compare(a.product.name, b.product.name);
    });
  }, [prepared, deferredSearch, status, issues, category, mapping, optimization, sort, direction, drafts]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selectedProducts = useMemo(() => (products ?? []).filter(product => selected.has(product.name)), [products, selected]);
  const editorProduct = editing ? productsByName.get(editing) : undefined;
  const initialLoading = data === null && !error;
  const emptyValue = initialLoading ? "Loading…" : unavailable;
  const connection = !data ? emptyValue : source === "file" ? "Imported read-only snapshot" : ({ not_configured: "Not configured", file_workspace: "Local file workspace", local_mock: "Local demonstration", snapshot_available: "Saved snapshot available", awaiting_retrieval: "Configured; retrieval not verified" }[data.connectionStatus]);
  async function persist(updates: Record<string, MerchantDraft | null>) {
    if (!scope || !draftsReady) throw new Error("Local draft storage is not ready.");
    setSaving(true); setError(""); setMessage("");
    try {
      await saveDrafts(scope, updates);
      setDrafts(previous => { const next = { ...previous }; for (const [name, draft] of Object.entries(updates)) { if (draft) next[name] = draft; else delete next[name]; } return next; });
      setMessage(`Saved ${Object.keys(updates).length} local draft update(s). Google and website products remain unchanged.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Drafts could not be saved. Your previous saved drafts remain available."); throw caught; }
    finally { setSaving(false); }
  }
  async function saveOne(name: string, draft: MerchantDraft | null) { try { await persist({ [name]: draft }); } catch { /* Error is visible; retain editor values. */ } }
  async function applyChanges(changes: BulkPreview["changes"]) { await persist(Object.fromEntries(changes.map(change => [change.productName, change.draft]))); }
  async function exportSelected(format: "csv" | "xlsx") {
    setBusy(true); setError("");
    try {
      const transfer = await import("@/lib/channels/google-merchant/transfer");
      if (format === "csv") downloadFile(transfer.exportMerchantCsv(selectedProducts, drafts), "merchant-drafts.csv", "text/csv;charset=utf-8");
      else downloadFile(await transfer.exportMerchantExcel(selectedProducts, drafts), "merchant-drafts.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      setMessage(`Exported ${selectedProducts.length} selected product(s). Edit draft_* columns; keep identity and current_* columns unchanged.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Export failed."); }
    finally { setBusy(false); }
  }
  async function importFile(file: File) {
    if (!canLeaveEditor()) return;
    setEditing(null); editorDirty.current = false; setBulkOpen(false);
    setBusy(true); setError(""); setImportPreview(null);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Import files must be smaller than 10 MB.");
      const transfer = await import("@/lib/channels/google-merchant/transfer"); setImportPreview(await transfer.previewMerchantImport({ name: file.name, data: await file.arrayBuffer() }, products ?? [], drafts));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The file could not be imported."); }
    finally { setBusy(false); }
  }
  const importChanges = useMemo(() => (importPreview?.accepted ?? []).map(row => {
    const product = productsByName.get(row.productName)!;
    const before = getProposedValues(product, drafts[row.productName]);
    const after = getProposedValues(product, row.draft ?? undefined);
    return { productName: row.productName, before, after, draft: row.draft };
  }), [importPreview, productsByName, drafts]);
  async function openSnapshot(file: File) {
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError("");
    try {
      if (file.size > 50_000_000) throw new Error("Snapshot files must be smaller than 50 MB.");
      const snapshot = validateSnapshotImport(JSON.parse(await file.text()));
      if (active.current !== controller || controller.signal.aborted) return;
      showData({ mode: "live", retrievalEnabled: false, connectionStatus: "snapshot_available", snapshot }, "file");
      try {
        await saveRememberedSnapshot(snapshot, controller.signal);
        if (active.current === controller && !controller.signal.aborted) setMessage("Opened and remembered this read-only retrieval in this browser. It will return after refresh when no configured snapshot is available. Drafts are saved separately.");
      } catch {
        if (active.current === controller && !controller.signal.aborted) {
          setMessage("Opened this read-only retrieval for the current tab.");
          setError("This retrieval could not be remembered in browser storage. Keep this tab open or reopen the file after refreshing. Your saved drafts are separate.");
        }
      }
    } catch (caught) { if (active.current === controller && !controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Invalid Merchant snapshot file."); }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }
  async function forgetSnapshot() {
    if (!canLeaveEditor() || !window.confirm("Forget this imported snapshot and remove its remembered copy from this browser? Saved drafts will remain available.")) return;
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(""); setMessage("");
    try {
      await clearRememberedSnapshot(controller.signal);
      if (active.current !== controller || controller.signal.aborted) return;
      showData({ mode: "disabled", retrievalEnabled: false, connectionStatus: "file_workspace", snapshot: { account: null, products: null, dataSources: null, lastSuccessAt: null, lastError: null, lastRun: null } }, "server");
      setMessage("Forgot the imported snapshot. Your saved drafts remain in this browser. Use Refresh snapshot to check configured data or open another retrieval file.");
    } catch {
      if (active.current === controller && !controller.signal.aborted) setError("The imported snapshot could not be forgotten. It is still open and your saved drafts are unchanged.");
    } finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }
  function toggleProduct(name: string, checked: boolean) { setSelected(previous => { const next = new Set(previous); if (checked) next.add(name); else next.delete(name); return next; }); }
  function cell(column: Column, row: typeof prepared[number]) {
    const { product, values, draftStatus } = row;
    if (column === "image") return <ProductThumbnail product={product} />;
    if (column === "design") return <><strong>{product.mapping.designNumber || product.offerId}</strong><small>{product.mapping.status}</small></>;
    if (column === "identity") return <span className={styles.identity}>{product.name}</span>;
    if (column === "title") return <strong className={styles.cellText}>{values.title || "Untitled product"}</strong>;
    if (column === "description") return <span className={styles.cellText} title={values.description}>{values.description || unavailable}</span>;
    if (column === "price") return price(product);
    if (column === "availability") return product.availability || unavailable;
    if (column === "category") return values.googleProductCategory || unavailable;
    if (column === "type") return values.productType || unavailable;
    if (column === "status") return <span className={styles.statusText}>{productEligibility(product).join(", ")}</span>;
    if (column === "issues") return <span title={product.issues.map(issue => `${issue.code}: ${issue.description}`).join("\n")}>{product.issues.length}{product.issues.length > 0 && <small>{product.issues[0].code}</small>}</span>;
    return <><span className={`${styles.badge} ${draftStatus !== "unchanged" ? styles.draftBadge : ""}`}>{draftStatus === "unchanged" ? "Unchanged" : draftStatus === "edited" ? "Draft edited" : "Review required"}</span>{drafts[product.name] && <small>{date(drafts[product.name].updatedAt)}</small>}</>;
  }
  return <MerchantShell>
    <div className={styles.heading}><div><span className={styles.eyebrow}>CHANNEL MANAGEMENT</span><h1>Google Merchant Product Manager</h1><p>Review products, prepare better content and save local drafts.</p></div><div className={styles.actions}>
      <button onClick={() => { if (canLeaveEditor()) void load(); }} disabled={busy || saving}><RefreshCw size={16} />Refresh snapshot</button>
      <button onClick={() => { if (canLeaveEditor()) snapshotInput.current?.click(); }} disabled={busy || saving}><Upload size={16} />Open retrieval file</button>
      {data?.mode === "live" && source === "server" && data.retrievalEnabled && <button disabled={busy || saving} onClick={() => { if (canLeaveEditor() && window.confirm("Retrieve products from Google and save a read-only snapshot?")) void load(true); }}>Retrieve from Google</button>}
    </div></div>
    <input ref={snapshotInput} hidden type="file" accept=".json,application/json" aria-label="Open Merchant retrieval JSON" onChange={event => { const file = event.target.files?.[0]; if (file) void openSnapshot(file); event.target.value = ""; }} />
    <input ref={transferInput} hidden type="file" accept=".csv,.xlsx" aria-label="Import edited Merchant spreadsheet" onChange={event => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ""; }} />
    {data?.mode === "mock" && <p className={styles.mock} role="status"><strong>LOCAL MOCK DATA</strong> — Synthetic products for development. Local drafts never modify Google or the website.</p>}
    {source === "file" && <p className={styles.notice}><strong>LOCAL RETRIEVAL FILE</strong> · {data?.snapshot.account?.accountName || data?.snapshot.account?.accountId} · Current Google values are from the imported read-only snapshot.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}{message && <p className={styles.success} role="status">{message}</p>}{busy && <p role="status">Loading Merchant information…</p>}
    <section className={styles.connection} aria-label="Connection and retrieval status"><div><span>Connection</span><strong>{connection}</strong></div><div><span>Merchant account</span><strong>{data?.snapshot.account?.accountName || emptyValue}</strong><small>{data?.snapshot.account?.accountId}</small></div><div><span>Last retrieval (IST)</span><strong>{data ? date(data.snapshot.lastSuccessAt) : emptyValue}</strong></div><div><span>Local drafts</span><strong>{scope ? draftsReady ? "Browser storage ready" : "Storage unavailable" : emptyValue}</strong></div></section>
    {data?.connectionStatus === "file_workspace" && <p className={styles.notice}>Open a retrieval file to review products and edit drafts. Files and drafts stay in this browser.</p>}
    {data?.mode === "disabled" && data.connectionStatus !== "file_workspace" && <p className={styles.notice}>Open a retrieval file to start reviewing products and preparing drafts. Statistics remain unavailable until products are loaded.</p>}
    {data?.snapshot.lastError && <p className={styles.error}>Last retrieval error: {data.snapshot.lastError}</p>}
    <section className={styles.stats} aria-label="Product statistics">{([
      ["Total products", counts?.total], ["Approved", counts?.approved], ["Disapproved", counts?.disapproved], ["Pending", counts?.pending], ["With issues", products == null ? undefined : products.filter(product => product.issues.length > 0).length], ["Draft changes", products == null || !draftsReady ? undefined : editedCount], ["Unmatched", counts?.unmatched], ["Eligibility unavailable", counts?.unknown],
    ] as const).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value === undefined ? emptyValue : value.toLocaleString("en-IN")}</strong></div>)}</section>
    <p className={styles.help}>Eligibility counts can overlap across countries and destinations. Table content includes saved draft values; open the editor to compare with Google. Drafts belong to this browser and account—export them for backup or sharing.</p>
    <section className={styles.panel} aria-label="Merchant product listing">
      <header className={styles.sectionHeading}><h2>Merchant products</h2><details className={styles.columnPicker}><summary><SlidersHorizontal size={16} />Columns</summary><div>{COLUMNS.map(column => <label key={column}><input type="checkbox" checked={columns.includes(column)} onChange={event => setColumns(previous => event.target.checked ? COLUMNS.filter(value => previous.includes(value) || value === column) : previous.filter(value => value !== column))} />{COLUMN_LABELS[column]}</label>)}</div></details></header>
      <div className={styles.filters}>
        <label>Search<input type="search" placeholder="Title, description, design or Merchant ID" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Eligibility<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="all">All eligibility</option><option value="approved">Approved in any destination</option><option value="disapproved">Disapproved in any destination</option><option value="pending">Pending in any destination</option><option value="unknown">Unavailable</option></select></label>
        <label>Issues<select value={issues} onChange={event => { setIssues(event.target.value); setPage(1); }}><option value="all">All products</option><option value="with">With issues</option><option value="errors">Disapproval errors</option><option value="without">Without issues</option></select></label>
        <label>Google category<select value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option value="all">All categories</option><option value="missing">Unavailable category</option>{categories.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Website match<select value={mapping} onChange={event => { setMapping(event.target.value); setPage(1); }}><option value="all">All mappings</option><option value="matched">Matched</option><option value="unmatched">Unmatched</option><option value="ambiguous">Ambiguous</option></select></label>
        <label>Optimization<select value={optimization} onChange={event => { setOptimization(event.target.value); setPage(1); }}><option value="all">All drafts</option><option value="edited">Edited products</option><option value="unchanged">Unchanged products</option><option value="review">Needs review</option></select></label>
      </div>
      <div className={styles.tableToolbar}><div className={styles.actions}><label>Sort by<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="title">Title</option><option value="design">Design number</option><option value="price">Price</option><option value="category">Google category</option><option value="status">Approval status</option><option value="edited">Last edited</option></select></label><button aria-label="Toggle sort direction" onClick={() => setDirection(value => value === "asc" ? "desc" : "asc")}>{direction === "asc" ? "Ascending ↑" : "Descending ↓"}</button></div><div className={styles.actions}><button disabled={!selectedProducts.length || busy || saving} onClick={() => void exportSelected("csv")}><Download size={15} />Export CSV</button><button disabled={!selectedProducts.length || busy || saving} onClick={() => void exportSelected("xlsx")}><Download size={15} />Export Excel</button><button disabled={!products?.length || busy || saving || !draftsReady} onClick={() => { if (canLeaveEditor()) { setEditing(null); editorDirty.current = false; setBulkOpen(false); transferInput.current?.click(); } }}><Upload size={15} />Import edits</button></div></div>
      <div className={styles.selectionBar}><strong>{selectedProducts.length} selected</strong><button disabled={!filtered.length || busy || saving} onClick={() => setSelected(new Set(filtered.map(row => row.product.name)))}>Select all {filtered.length} filtered</button><button disabled={!selectedProducts.length || busy || saving} onClick={() => setSelected(new Set())}>Clear selection</button><button className={styles.primary} disabled={!selectedProducts.length || !draftsReady || saving || busy} onClick={() => { if (canLeaveEditor()) { setEditing(null); setBulkOpen(true); setImportPreview(null); } }}>Bulk edit selected</button><span>{filtered.length} matching product(s)</span></div>
      {products == null ? <p>{initialLoading ? "Loading Merchant products…" : "Products are unavailable until a complete retrieval succeeds or a retrieval file is opened."}</p> : <><div className={`${styles.tableScroll} ${styles.gridScroll}`}><table className={styles.productTable}><thead><tr><th><input type="checkbox" aria-label="Select visible products" disabled={busy || saving} checked={visible.length > 0 && visible.every(row => selected.has(row.product.name))} onChange={event => { const checked = event.target.checked; setSelected(previous => { const next = new Set(previous); for (const row of visible) { if (checked) next.add(row.product.name); else next.delete(row.product.name); } return next; }); }} /></th>{columns.map(column => <th key={column}>{COLUMN_LABELS[column]}</th>)}<th>Edit</th></tr></thead><tbody>{visible.map(row => <tr key={row.product.name} className={selected.has(row.product.name) ? styles.selectedRow : ""}><td><input type="checkbox" aria-label={`Select ${row.product.offerId}`} disabled={busy || saving} checked={selected.has(row.product.name)} onChange={event => toggleProduct(row.product.name, event.target.checked)} /></td>{columns.map(column => <td key={column} className={column === "title" || column === "description" ? styles.wideCell : ""}>{cell(column, row)}</td>)}<td><button disabled={!draftsReady || saving || busy} aria-expanded={editing === row.product.name} onClick={() => { if (canLeaveEditor()) { setEditing(row.product.name); setBulkOpen(false); } }}>Edit<span className={styles.srOnly}> {row.product.offerId}</span></button></td></tr>)}</tbody></table></div>{filtered.length === 0 && <p>No products match these filters.</p>}<nav className={styles.pagination} aria-label="Merchant product pages"><label>Rows<select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={20}>20</option><option value={50}>50</option><option value={100}>100</option></select></label><span>Page {currentPage} of {pages}</span><button disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</button><button disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Next</button></nav></>}
    </section>
    {bulkOpen && <BulkEditor key={selectedProducts.map(product => product.name).join("|")} products={selectedProducts} drafts={drafts} saving={saving || busy} onClose={() => setBulkOpen(false)} onApply={async changes => { await applyChanges(changes); setBulkOpen(false); }} />}
    {importPreview && <ChangePreview title="Spreadsheet import preview" changes={importChanges} rejected={importPreview.rejected.map(row => ({ productName: row.productName || `Row ${row.row}`, reason: row.errors.join("; ") }))} unchanged={importPreview.unchanged} saving={saving || busy} onCancel={() => setImportPreview(null)} onApply={() => void applyChanges(importChanges).then(() => setImportPreview(null)).catch(() => {})} />}
    {editorProduct && <ProductEditor key={`${editorProduct.name}:${drafts[editorProduct.name]?.updatedAt ?? "none"}`} product={editorProduct} draft={drafts[editorProduct.name]} saving={saving || busy} onSave={saveOne} onDirtyChange={value => { editorDirty.current = value; }} onClose={() => { if (canLeaveEditor()) { setEditing(null); editorDirty.current = false; } }}><ProductDetails product={editorProduct} /></ProductEditor>}
    <details className={styles.sourcesPanel}><summary>Data sources and retrieval details</summary><dl className={styles.metadata}><div><dt>Last run</dt><dd>{data?.snapshot.lastRun?.status || unavailable}</dd></div><div><dt>Last error</dt><dd>{data?.snapshot.lastError || (data?.snapshot.lastRun ? "None recorded" : unavailable)}</dd></div></dl>{data?.snapshot.dataSources == null ? <p>{unavailable}</p> : data.snapshot.dataSources.length === 0 ? <p>No data sources returned.</p> : <ul className={styles.sources}>{data.snapshot.dataSources.map(source => <li key={source.name}><strong>{source.displayName || source.name}</strong><p>{source.name} · {source.input || unavailable}</p><p>Feed: {source.feedLabel || unavailable} · Language: {source.contentLanguage || unavailable} · Countries: {source.countries.join(", ") || unavailable}</p></li>)}</ul>}{source === "file" && <button disabled={busy || saving} onClick={() => void forgetSnapshot()}>Forget imported snapshot</button>}</details>
  </MerchantShell>;
}

