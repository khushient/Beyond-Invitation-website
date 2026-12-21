import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import Link from "next/link";
import { OrderShell } from "@/components/admin/OrderShippingDashboard";
import shared from "@/components/admin/OrderShipping.module.css";
import { paymentReconciliation } from "@/lib/admin/payment-reconciliation";
import styles from "./report.module.css";

export const dynamic = "force-dynamic";

const path = "/admin/orders/reconciliation";
const dates = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const labels = {
  none: "No payment",
  failed: "Failed attempts only",
  created: "Payment started",
  authorized: "Authorized, awaiting capture",
  captured: "Captured",
  refunded: "Refund reported",
  mismatch: "Payment details conflict",
  unavailable: "Check unavailable",
  wrong_key: "Different or unknown payment key",
  missing: "No order found by receipt",
};

export default function ReconciliationPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage(path, searchParams, () => renderReport({ searchParams }));
}

async function renderReport({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filter = typeof params.filter === "string" ? params.filter : "pending";
  const cursor = typeof params.cursor === "string" ? params.cursor : undefined;
  const reference = typeof params.reference === "string" ? params.reference.trim() : "";
  const { report, error, status } = await paymentReconciliation({ filter, cursor, reference });

  return <OrderShell title="Payment reconciliation">
    <div className={shared.heading}>
      <div>
        <Link href="/admin/orders" className={shared.accountLink}>Back to orders</Link>
        <h1>Payment reconciliation</h1>
        <p>Compare website orders with Razorpay. This report is read-only.</p>
      </div>
    </div>
    {!report ? <div className={shared.empty} role="alert">
      <p>{error}</p>
      {status === 401
        ? <Link className={shared.primary} href={`/sign-in?next=${encodeURIComponent(path)}`}>Sign in</Link>
        : status !== 403 && <a href={path} className={shared.secondary}>Reload report</a>}
    </div> : <>
      <div className={styles.controls}>
        <form action={path}>
          <label className={shared.modeFilter}>Website orders
            <select name="filter" defaultValue={filter}>
              <option value="pending">All pending</option>
              <option value="expired">Expired pending</option>
              <option value="unlinked">Missing gateway link</option>
              <option value="paid">Paid</option>
            </select>
          </label>
          <button className={shared.secondary}>Show orders</button>
        </form>
        <form action={path}>
          <label className={shared.search}>
            <input type="search" name="reference" aria-label="Find a website or Razorpay order ID"
              placeholder="Website or Razorpay order ID" defaultValue={reference} required maxLength={70} />
          </label>
          <button className={shared.primary}>Find order</button>
        </form>
      </div>
      <div className={styles.summary}>
        <span><strong>{report.rows.filter(row => row.needsReview).length} of {report.rows.length}</strong> on this page need review</span>
        <span>Checked {dates.format(new Date(report.checkedAt))} IST</span>
        <form action={path}>
          <input type="hidden" name="filter" value={filter} />
          {cursor && <input type="hidden" name="cursor" value={cursor} />}
          {reference && <input type="hidden" name="reference" value={reference} />}
          <button className={shared.accountLink}>Refresh</button>
        </form>
      </div>
      {!report.rows.length ? <div className={shared.empty}>No matching website orders.</div> :
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Payment comparisons">
          <table className={styles.report}>
            <thead><tr><th>Website order</th><th>Amount</th><th>Website status</th><th>Razorpay</th><th>Review</th></tr></thead>
            <tbody>{report.rows.map((row) => {
              const gateway = row.gateway;
              const gatewayId = "orderId" in gateway ? gateway.orderId : row.orderId;
              return <tr key={row.id}>
                <td><code>{row.id}</code><small>{dates.format(new Date(row.createdAt))} IST</small></td>
                <td><strong>{money.format(row.amountPaise / 100)}</strong><small>{row.mode} mode</small></td>
                <td>{row.paymentStatus === "paid" ? "Paid" : row.expired ? "Pending · expired" : "Pending"}
                  {!row.orderId && <small>Missing gateway link</small>}
                  {row.paymentId && <code>{row.paymentId}</code>}
                  {row.paymentStatus === "pending" && <small>{row.expired ? "Expired" : "Expires"} {dates.format(new Date(row.expiresAt))} IST</small>}
                </td>
                <td>{labels[gateway.status]}
                  {gatewayId && <code>{gatewayId}</code>}
                  {"paymentId" in gateway && gateway.paymentId && <code>{gateway.paymentId}</code>}
                </td>
                <td><span className={`${shared.badge} ${row.needsReview ? shared.test : shared.live}`}>
                  {row.needsReview ? "Review" : "Consistent"}
                </span></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      <p className={shared.notice}>For a captured payment still marked pending, verify the order and payment IDs in Razorpay and check webhook delivery. Never ask the customer to pay again while confirmation is pending.</p>
      <div className={shared.toolbar}>
        <Link href={path} prefetch={false} className={shared.accountLink}>Latest pending orders</Link>
        {report.nextCursor && <Link href={{ pathname: path, query: { filter, cursor: report.nextCursor } }}
          prefetch={false} className={shared.secondary}>Older orders</Link>}
      </div>
    </>}
  </OrderShell>;
}
