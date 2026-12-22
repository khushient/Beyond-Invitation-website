"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, CheckCircle2, ChevronDown, History, RotateCcw, Save, X,
} from "lucide-react";
import {
  channels, isClosed, isLead, isStatus, leadAmount, lossReasons, statuses, statusOptions, todayIST, validateLeadDetails,
  type HistoryPage, type Lead, type LeadChange, type LeadDetails, type LeadStatus,
} from "@/lib/enquiry-leads";
import shared from "./OrderShipping.module.css";

const badgeColours = {
  new: "bg-blue-50 text-blue-800", contacted: "bg-purple-50 text-purple-800",
  interested: "bg-amber-50 text-amber-900", quotation_sent: "bg-indigo-50 text-indigo-800",
  converted: "bg-emerald-50 text-emerald-800", lost: "bg-red-50 text-red-800",
  unreviewed: "bg-stone-100 text-stone-700",
};
const field = "w-full min-w-0 max-w-full rounded-[10px] border border-[var(--line)] bg-white px-3 py-2 text-base font-normal text-[var(--ink)] focus:border-maroon focus:!outline-none focus:ring-2 focus:ring-maroon/10 disabled:opacity-60";
const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});
const calendar = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const statusLabel = (status: Lead["status"]) => status ? statuses[status] : "Unreviewed";

export function LeadBadge({ status }: { status: Lead["status"] }) {
  return <span className={`inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold leading-4 ${badgeColours[status ?? "unreviewed"]}`}>
    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />{statusLabel(status)}
  </span>;
}

function Updated({ lead }: { lead: Lead }) {
  if (!lead.updatedAt) return <p className="text-sm text-[var(--muted)]">Historical enquiry awaiting its first review.</p>;
  return <p className="text-sm leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">
    <time dateTime={lead.updatedAt}>{timestamp.format(new Date(lead.updatedAt))} IST</time>
    {" · "}{lead.updatedBy ? `Updated by ${lead.updatedBy}` : "Automatically marked New"}
  </p>;
}

function ChangeDetails({ details: d }: { details: LeadDetails }) {
  const rows = [
    ["Reopened because", d.reopenReason],
    ["Quotation amount", d.quotationAmount !== undefined && currency.format(d.quotationAmount)],
    ["Quotation reference", d.quotationReference],
    ["Quotation date", d.quotationDate && calendar.format(new Date(d.quotationDate))],
    ["Order reference", d.orderReference],
    ["Final order value", d.conversionValue !== undefined && currency.format(d.conversionValue)],
    ["Conversion date", d.conversionDate && calendar.format(new Date(d.conversionDate))],
    ["Channel", d.conversionChannel && channels[d.conversionChannel]],
    ["Loss reason", d.lostReason && lossReasons[d.lostReason]],
    ["Remarks", d.remarks],
  ] as const;
  return <dl className="space-y-1 text-sm [overflow-wrap:anywhere]">
    {rows.map(([label, value]) => value && <div key={label} className="flex flex-wrap gap-x-2">
      <dt className="font-semibold text-[var(--muted)]">{label}</dt><dd className="min-w-0 whitespace-pre-wrap">{value}</dd>
    </div>)}
  </dl>;
}

async function readHistory(id: string, before: number | null, signal: AbortSignal): Promise<HistoryPage> {
  const url = `/api/admin/contact-enquiries/${id}/status-history` + (before ? `?before=${before}` : "");
  const res = await fetch(url, { credentials: "same-origin", cache: "no-store", signal });
  if (!res.ok) throw new Error();
  const data = await res.json();
  if (!isLead(data?.lead) || !Array.isArray(data.entries) || !data.entries.every(isLead)) throw new Error();
  return data;
}

function StatusHistory({ id }: { id: string }) {
  const [entries, setEntries] = useState<LeadChange[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => { controller.abort(); setState("error"); }, 20_000);
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const page = await readHistory(id, before, controller.signal);
        if (controller.signal.aborted) return;
        setEntries(current => before ? [...current, ...page.entries] : page.entries);
        setNext(page.nextBefore);
        setState("ready");
      } catch {
        if (!controller.signal.aborted) setState("error");
      } finally { clearTimeout(timeout); }
    });
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [id, before, attempt]);

  return <div className="border-t border-[var(--line-soft)] text-sm" aria-busy={state === "loading"}>
    <ol className="divide-y divide-[var(--line-soft)]">
      {entries.map(entry => <li key={entry.version} className="space-y-2 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span>{statusLabel(entry.previousStatus)}</span><ArrowRight size={15} aria-label="to" />
          <LeadBadge status={entry.status} />
        </div>
        <Updated lead={entry} />
        <ChangeDetails details={entry.details} />
      </li>)}
    </ol>
    {state === "loading" ? <p role="status" className="pt-3">Loading history…</p>
      : state === "error" ? <p role="alert" className="pt-3 text-maroon">Couldn’t load status history.{" "}
        <button type="button" className="underline" onClick={() => { setState("loading"); setAttempt(a => a + 1); }}>Retry</button></p>
      : next ? <button type="button" className="py-2 text-maroon underline" onClick={() => { setState("loading"); setBefore(next); }}>Older changes</button>
      : !entries.length && <p className="pt-3 text-[var(--muted)]">No status changes yet.</p>}
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-[var(--muted)]">{label}{children}</label>;
}

function AmountInput({ value, onChange }: { value: string; onChange: React.ChangeEventHandler<HTMLInputElement> }) {
  const [focused, setFocused] = useState(false);
  let display = value;
  if (!focused && value) {
    try {
      const amount = leadAmount(value);
      if (amount !== undefined) display = currency.format(amount);
    } catch { /* Preserve invalid input alongside the validation message. */ }
  }
  return <input className={field} inputMode="decimal" placeholder="0.00" value={display} onChange={onChange}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />;
}

type Props = {
  id: string;
  name: string;
  lead: Lead;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onChange: (lead: Lead, saved: boolean) => void;
};

export default function EnquiryLeadManagement({ id, name, lead, disabled, onBusy, onChange }: Props) {
  const closed = isClosed(lead.status);
  const [reopening, setReopening] = useState(false);
  const [status, setStatus] = useState<LeadStatus | "">("");
  const [fields, setFields] = useState<Partial<Record<keyof LeadDetails, string>>>({});
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const operation = useRef<{ body: string; id: string } | null>(null);
  const pending = useRef(false);
  const confirm = useRef<HTMLDialogElement>(null);
  const busy = disabled || saving;

  function reset() {
    setFields({}); setStatus(""); setError(""); setConflict(false); setReopening(false);
    operation.current = null;
  }
  function bind(key: keyof LeadDetails) {
    return { value: fields[key] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setFields(current => ({ ...current, [key]: e.target.value }));
      setError("");
    } };
  }
  let details: LeadDetails | undefined;
  let validation = "";
  if (status) {
    try {
      details = validateLeadDetails(status, reopening ? { ...fields, reopenReason: fields.reopenReason ?? "" } : fields);
    } catch (e) { validation = e instanceof Error ? e.message : "Check the status details."; }
  }
  const canSave = !!status && !!details && !busy && !conflict;

  async function submit(reload = false) {
    if (pending.current || busy || (!reload && !canSave)) return;
    pending.current = true;
    setSaving(true); onBusy(true); setError("");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      if (reload) {
        const page = await readHistory(id, null, controller.signal);
        onChange(page.lead, false);
        reset();
        return;
      }
      const payload = { status, details, version: lead.version };
      const body = JSON.stringify(payload);
      if (operation.current?.body !== body) operation.current = { body, id: crypto.randomUUID() };
      const response = await fetch(`/api/admin/contact-enquiries/${id}/status`, {
        method: "PATCH", cache: "no-store", credentials: "same-origin", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, operationId: operation.current.id }),
      });
      const result = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        setError(typeof result?.error === "string" ? result.error : "Couldn’t save this status. Try again.");
        return;
      }
      if (!isLead(result?.lead) || result.lead.status !== status || result.lead.version !== lead.version + 1) throw new Error();
      onChange(result.lead, true);
      reset();
    } catch {
      setError(reload ? "Couldn’t reload this lead. Try again." : "Couldn’t confirm the update. Your entries are still here. Try saving again.");
    } finally {
      clearTimeout(timeout);
      pending.current = false; setSaving(false); onBusy(false);
    }
  }

  return <section aria-label="Lead Management" className="mt-5 min-w-0 space-y-3 rounded-[14px] border border-[var(--line)] bg-white p-3.5 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="!m-0">Lead Management</h3>
      <LeadBadge status={lead.status} />
    </div>
    <Updated lead={lead} />
    <ChangeDetails details={lead.details} />
    {closed && !reopening ? <button type="button" className={shared.secondary} disabled={busy} onClick={() => setReopening(true)}>
      <RotateCcw size={16} aria-hidden="true" />Reopen Lead
    </button> : <form className="space-y-3 border-t border-[var(--line-soft)] pt-3" onSubmit={e => {
      e.preventDefault();
      if (!canSave || !status) return;
      if (isClosed(status)) confirm.current?.showModal();
      else void submit();
    }}>
      <fieldset className="min-w-0 space-y-3" disabled={busy || conflict}>
        <Field label={reopening ? "Reopen Lead as" : "Change Status"}>
          <select className={field} required value={status} onChange={e => {
            const value = e.target.value;
            setStatus(isStatus(value) ? value : "");
            setFields(current => ({
              remarks: current.remarks, ...(reopening ? { reopenReason: current.reopenReason } : {}),
              ...(value === "converted" ? { conversionDate: todayIST() } : {}),
            }));
            setError("");
          }}>
            <option value="">Select a status</option>
            {statusOptions.filter(s => s !== lead.status && (!closed || !isClosed(s))).map(s => <option key={s} value={s}>{statuses[s]}</option>)}
          </select>
        </Field>
        {status === "contacted" && <p className="text-sm text-[var(--muted)]">Use Contacted only after a successful conversation with the customer.</p>}
        {reopening && <Field label="Reason for reopening *">
          <input required className={field} maxLength={500} {...bind("reopenReason")} />
        </Field>}
        {status === "quotation_sent" && <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Quotation amount (₹)"><AmountInput {...bind("quotationAmount")} /></Field>
          <Field label="Quotation reference"><input className={field} maxLength={100} {...bind("quotationReference")} /></Field>
          <Field label="Quotation date"><input className={field} type="date" {...bind("quotationDate")} /></Field>
        </div>}
        {status === "converted" && <>
          <p className="text-sm text-[var(--muted)]">Records a reported sale only. Orders and payments stay unchanged.</p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field label="Order reference"><input className={field} maxLength={100} {...bind("orderReference")} /></Field>
            <Field label="Final order value (₹)"><AmountInput {...bind("conversionValue")} /></Field>
            <Field label="Conversion date *"><input className={field} required type="date" max={todayIST()} {...bind("conversionDate")} /></Field>
            <Field label="Conversion channel *"><select className={field} required {...bind("conversionChannel")}>
              <option value="">Choose a channel</option>
              {Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></Field>
          </div>
        </>}
        {status === "lost" && <Field label="Loss reason *">
          <select className={field} required {...bind("lostReason")}>
            <option value="">Choose a reason</option>
            {Object.entries(lossReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>}
        <Field label={fields.lostReason === "other" ? "Status remarks *" : "Status remarks"}>
          <textarea className={field + " resize-y"} rows={2} maxLength={2000} required={fields.lostReason === "other"}
            placeholder="Add context for the status change" {...bind("remarks")} />
        </Field>
      </fieldset>
      {validation && <p className="text-sm text-[var(--muted)]" aria-live="polite">{validation}</p>}
      {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}
        {conflict && <button type="button" disabled={busy} className="block py-2 underline" onClick={() => void submit(true)}>Reload latest</button>}
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={`${shared.primary} !w-auto max-sm:grow`} disabled={!canSave}>
          <Save size={16} aria-hidden="true" />{saving ? "Updating…" : "Save Changes"}
        </button>
        <button type="button" className={shared.secondary} disabled={busy} onClick={reset}>Cancel</button>
      </div>
    </form>}
    <details className="border-t border-[var(--line-soft)]" onToggle={e => setHistoryOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 pt-3 font-semibold text-maroon">
        <History size={17} aria-hidden="true" />Status History
        <ChevronDown size={16} className={historyOpen ? "ml-auto rotate-180" : "ml-auto"} aria-hidden="true" />
      </summary>
      {historyOpen && <StatusHistory id={id} />}
    </details>
    <dialog ref={confirm} aria-labelledby="confirm-lead" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-6 text-[var(--ink)] shadow-xl backdrop:bg-black/40">
      <h3 id="confirm-lead">Mark as {status && statuses[status]}?</h3>
      <p className="my-4 text-sm text-[var(--muted)] [overflow-wrap:anywhere]">
        This closes the enquiry from {name}. {status === "converted" ? "This records a reported sale without changing any order or payment." : "The loss reason will remain in status history."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={shared.secondary} onClick={() => confirm.current?.close()}><X size={16} aria-hidden="true" />Cancel</button>
        <button type="button" className={shared.primary} disabled={!canSave} onClick={() => { confirm.current?.close(); void submit(); }}>
          <CheckCircle2 size={16} aria-hidden="true" />Confirm {status && statuses[status]}
        </button>
      </div>
    </dialog>
  </section>;
}
