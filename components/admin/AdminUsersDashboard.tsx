"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  ADMIN_PAGE_SIZE,
  type AccountPreview,
  type AccessAction,
  type Administrator,
  type AdminDirectory,
} from "@/lib/admin/user-types";
import AdminWorkspace from "./AdminWorkspace";
import workspace from "./ItemDashboard.module.css";
import shared from "./OrderShipping.module.css";
import styles from "./AdminUsersDashboard.module.css";

const endpoint = "/api/admin/users";
const roles = {
  customer: "Customer",
  admin: "Admin",
  super_admin: "Super Admin",
};
const actions = { grant: "Grant Admin Access", revoke: "Revoke Admin Access" };
const dates = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const timestamps = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
type Selection =
  | { action: AccessAction; user: AccountPreview }
  | { action: "details"; user: Administrator };

function date(value: string | null, time = false) {
  return value && Number.isFinite(Date.parse(value))
    ? (time ? timestamps : dates).format(new Date(value))
    : "—";
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(
  path: string,
  method: "GET" | "POST" | "PATCH",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(25000);
  const response = await fetch(endpoint + path, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok)
    throw new RequestError(
      data.error || "The request failed. Please retry.",
      response.status,
    );
  return data;
}

function Badge({ role }: Pick<AccountPreview, "role">) {
  return (
    <span className={styles.badge} data-role={role}>
      {roles[role]}
    </span>
  );
}

function Details({ user }: { user: AccountPreview }) {
  return (
    <dl className={styles.details}>
      <div>
        <dt>Full name</dt>
        <dd>{user.name || "—"}</dd>
      </div>
      <div>
        <dt>Email address</dt>
        <dd>{user.email || "—"}</dd>
      </div>
      <div>
        <dt>Email status</dt>
        <dd>{user.verified ? "Verified" : "Unverified"}</dd>
      </div>
      <div>
        <dt>Current role</dt>
        <dd>
          <Badge role={user.role} />
        </dd>
      </div>
      <div>
        <dt>Registered</dt>
        <dd>{date(user.registeredAt)}</dd>
      </div>
    </dl>
  );
}

function AccountDialog({
  selection,
  saving,
  onClose,
  onConfirm,
}: {
  selection: Selection;
  saving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const { action, user } = selection;
  const label =
    action === "details"
      ? "Administrator details"
      : action === "grant" && user.legacy
        ? "Migrate Admin Access"
        : actions[action];
  return (
    <dialog
      ref={dialog}
      className={workspace.dialog + " " + styles.dialog}
      aria-labelledby="account-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <h2 id="account-dialog">{label}</h2>
      <Details user={user} />
      {action === "details" ? (
        <dl className={styles.details}>
          <div>
            <dt>Admin since</dt>
            <dd>{date(user.adminSince)}</dd>
          </div>
          <div>
            <dt>Last sign-in (IST)</dt>
            <dd>{date(user.lastSignIn, true)}</dd>
          </div>
          <div>
            <dt>Account ID</dt>
            <dd>{user.id}</dd>
          </div>
        </dl>
      ) : (
        <p>
          {action === "revoke"
            ? "This person will lose admin access on their next request. Their customer account, orders and saved information will stay intact."
            : user.legacy
              ? "Keep this administrator’s existing access when the old access list is retired."
              : "This person will be able to manage orders, products, blogs and customer enquiries. Only Super Admins can change access."}
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className={shared.secondary}
          disabled={saving}
          onClick={onClose}
        >
          {action === "details" ? "Close" : "Cancel"}
        </button>
        {action !== "details" && (
          <button
            type="button"
            className={shared.primary}
            disabled={saving}
            onClick={onConfirm}
          >
            {saving ? "Saving…" : label}
          </button>
        )}
      </div>
    </dialog>
  );
}

export default function AdminUsersDashboard() {
  const [directory, setDirectory] = useState<AdminDirectory | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [preview, setPreview] = useState<AccountPreview | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState<"search" | "saving" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [blocked, setBlocked] = useState(0);
  const refresh = () => setRevision((value) => value + 1);

  function failure(cause: unknown, fallback: string) {
    if (!(cause instanceof RequestError)) return fallback;
    if (cause.status === 401 || cause.status === 403) setBlocked(cause.status);
    return cause.message;
  }

  useEffect(() => {
    if (blocked) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams({
            q: query.trim(),
            page: String(page),
          });
          const result = await request<AdminDirectory>(
            "?" + params,
            "GET",
            undefined,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          const last = Math.max(
            1,
            Math.ceil(result.matching / ADMIN_PAGE_SIZE),
          );
          if (page > last) setPage(last);
          else setDirectory(result);
        } catch (cause) {
          if (!controller.signal.aborted) {
            setDirectory(null);
            setLoadError(
              failure(
                cause,
                "Could not load administrators. Check your connection and retry.",
              ),
            );
          }
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      query ? 350 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [blocked, page, query, revision]);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy("search");
    setPreview(null);
    setError("");
    setSuccess("");
    try {
      setPreview(await request<AccountPreview>("/search", "POST", { email }));
    } catch (cause) {
      setError(
        failure(
          cause,
          "The search failed. Check your connection and try again.",
        ),
      );
    } finally {
      setBusy(null);
    }
  }

  async function confirmAccess() {
    if (busy || !selection || selection.action === "details") return;
    const { action, user } = selection;
    setBusy("saving");
    setError("");
    setSuccess("");
    try {
      const { changed } = await request<{ changed: boolean }>("", "PATCH", {
        action,
        id: user.id,
        email: user.email,
      });
      const message =
        action === "revoke"
          ? "Admin access revoked"
          : user.legacy
            ? "Admin access migrated"
            : "Admin access granted";
      setSuccess(
        changed
          ? message + " for " + (user.email || user.id) + "."
          : "This account already has the requested access.",
      );
      setEmail("");
      setQuery("");
      setPage(1);
    } catch (cause) {
      setError(
        failure(
          cause,
          "The result could not be confirmed. Check Recent access changes before retrying.",
        ),
      );
    } finally {
      setPreview(null);
      setSelection(null);
      setBusy(null);
      refresh();
    }
  }

  if (blocked)
    return (
      <main className="p-8 text-center" role="alert">
        <h1 className="mb-3 text-2xl font-semibold">
          {blocked === 401 ? "Your session has expired" : "Access Denied"}
        </h1>
        <Link
          className="underline"
          href={blocked === 401 ? "/sign-in?next=%2Fadmin%2Fusers" : "/account"}
        >
          {blocked === 401 ? "Sign in again" : "Back to my account"}
        </Link>
      </main>
    );

  const offset = (page - 1) * ADMIN_PAGE_SIZE;
  return (
    <AdminWorkspace title="Admin Users" users>
      <div className={workspace.heading}>
        <div>
          <h1>Admin Users</h1>
          <p>Manage who can open the admin dashboard.</p>
        </div>
        <button
          className={shared.secondary}
          onClick={refresh}
          disabled={loading || !!busy}
        >
          <RefreshCw
            size={16}
            className={loading ? shared.spin : undefined}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>
      <div className={shared.stats + " " + styles.stats}>
        <div>
          <Users aria-hidden="true" size={21} />
          <span>Total Administrators</span>
          <strong>{directory?.total ?? "—"}</strong>
          <small>Includes Super Admins</small>
        </div>
        <div>
          <ShieldCheck aria-hidden="true" size={21} />
          <span>Total Super Admins</span>
          <strong>{directory?.superAdmins ?? "—"}</strong>
          <small>Can manage admin access</small>
        </div>
      </div>
      {success && (
        <p role="status" className={styles.notice}>
          {success}
        </p>
      )}
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      <section className={styles.panel} aria-labelledby="add-admin">
        <h2 id="add-admin">Add Administrator</h2>
        <form className={styles.search} onSubmit={search}>
          <label>
            Registered email address
            <input
              type="email"
              autoComplete="off"
              required
              maxLength={254}
              placeholder="name@example.com"
              value={email}
              disabled={!!busy}
              onChange={(e) => {
                setEmail(e.target.value);
                setPreview(null);
                setError("");
                setSuccess("");
              }}
            />
          </label>
          <button className={shared.secondary} disabled={!!busy}>
            <Search aria-hidden="true" size={17} />
            {busy === "search" ? "Searching…" : "Search User"}
          </button>
        </form>
        {preview && (
          <div aria-live="polite" className={styles.preview}>
            <Details user={preview} />
            {preview.role === "super_admin" ? (
              <p>
                This account is already a Super Admin. Its access is protected.
              </p>
            ) : preview.role === "admin" && !preview.legacy ? (
              <p>This account is already an administrator.</p>
            ) : !preview.verified ? (
              <p>
                Ask this person to verify their email address, then search
                again.
              </p>
            ) : (
              <button
                className={shared.primary}
                disabled={!!busy}
                onClick={() => setSelection({ action: "grant", user: preview })}
              >
                <UserPlus size={17} aria-hidden="true" />
                {preview.legacy ? "Migrate Admin Access" : actions.grant}
              </button>
            )}
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="admin-list">
        <div className={styles.heading}>
          <h2 id="admin-list">Existing Administrators</h2>
          <input
            type="search"
            aria-label="Search administrators by name or email"
            placeholder="Search by name or email"
            maxLength={254}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </div>
        {loadError ? (
          <div role="alert">
            {loadError}{" "}
            <button className={shared.accountLink} onClick={refresh}>
              Retry
            </button>
          </div>
        ) : loading ? (
          <p role="status">Loading administrators…</p>
        ) : !directory?.users.length ? (
          <p>
            {query
              ? "No administrators match your search."
              : "No administrators found."}
          </p>
        ) : (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  {[
                    "No.",
                    "Name",
                    "Email address",
                    "Role",
                    "Admin since",
                    "Last sign-in (IST)",
                    "Actions",
                  ].map((h) => (
                    <th scope="col" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {directory.users.map((user, i) => (
                  <tr key={user.id}>
                    <td data-label="No.">{offset + i + 1}</td>
                    <td data-label="Name">{user.name || "—"}</td>
                    <td data-label="Email">{user.email || "—"}</td>
                    <td data-label="Role">
                      <div>
                        <Badge role={user.role} />
                        {user.legacy && <small>Legacy access</small>}
                      </div>
                    </td>
                    <td data-label="Admin since">{date(user.adminSince)}</td>
                    <td data-label="Last sign-in (IST)">
                      {date(user.lastSignIn, true)}
                    </td>
                    <td data-label="Actions">
                      <div className={styles.links}>
                        <button
                          disabled={!!busy}
                          onClick={() =>
                            setSelection({ user, action: "details" })
                          }
                        >
                          View Details
                        </button>
                        {user.legacy && user.verified && (
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              setSelection({ user, action: "grant" })
                            }
                          >
                            Migrate Admin Access
                          </button>
                        )}
                        {user.role === "admin" && (
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              setSelection({ user, action: "revoke" })
                            }
                          >
                            {actions.revoke}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className={styles.pager}>
              <span>
                {offset + 1}–{offset + directory.users.length} of{" "}
                {directory.matching}
              </span>
              {directory.matching > ADMIN_PAGE_SIZE && (
                <>
                  <button
                    className={shared.secondary}
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={15} />
                    Previous
                  </button>
                  <button
                    className={shared.secondary}
                    disabled={offset + ADMIN_PAGE_SIZE >= directory.matching}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                    <ChevronRight size={15} />
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="history">
        <h2 id="history">Recent access changes</h2>
        {!directory ? (
          <p>{loading ? "Loading history…" : "History unavailable."}</p>
        ) : !directory.history.length ? (
          <p>No access changes recorded yet.</p>
        ) : (
          <ol>
            {directory.history.map((event, i) => (
              <li className={styles.event} key={event.requestedAt + i}>
                <div>
                  <strong>
                    {event.action === "revoke" ? "Revoke" : event.previousRole === "admin" && event.result === "succeeded" ? "Migration" : "Grant"} ·{" "}
                    {event.result}
                  </strong>
                  <span>
                    {event.result !== "succeeded" && "Requested "}
                    {roles[event.previousRole]} → {roles[event.newRole]}
                  </span>
                  <span>
                    {date(event.completedAt || event.requestedAt, true)} IST
                  </span>
                </div>
                <p>{event.targetEmail || event.targetId} · by {event.actorEmail || event.actorId}</p>
                <details>
                  <summary>Account IDs</summary>
                  <p>Super Admin · {event.actorId}</p>
                  <p>Target · {event.targetId}</p>
                </details>
              </li>
            ))}
          </ol>
        )}
      </section>
      {selection && (
        <AccountDialog
          selection={selection}
          saving={busy === "saving"}
          onClose={() => setSelection(null)}
          onConfirm={confirmAccess}
        />
      )}
    </AdminWorkspace>
  );
}
