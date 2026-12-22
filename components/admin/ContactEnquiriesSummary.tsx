import type { ReactNode } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  CalendarRange,
  CalendarCheck,
  CircleAlert,
  Clock3,
  Inbox,
  PenTool,
  type LucideIcon,
} from "lucide-react";
import type { ContactEnquirySummary } from "@/lib/contact-enquiry-summary";

const count = new Intl.NumberFormat("en-IN");
const percent = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const updated = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

function Comparison({
  change,
  period,
}: {
  change: number | null;
  period: string;
}) {
  const comparison = period === "yesterday" ? period : `the ${period}`;
  const description = `${comparison} up to the same time in IST`;
  if (change === null) {
    return (
      <span title={`No enquiries for ${description}`}>
        No comparison available
        <span className="sr-only">. No enquiries for {description}</span>
      </span>
    );
  }
  const Arrow = change > 0 ? ArrowUpRight : ArrowDownRight;
  const colour =
    change > 0
      ? "text-emerald-800 bg-emerald-50"
      : change < 0
        ? "text-rose-800 bg-rose-50"
        : "bg-stone-100";
  return (
    <span
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1"
      title={`Compared with ${description}`}
    >
      <span
        className={`inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 font-bold tabular-nums ${colour}`}
      >
        {change !== 0 && (
          <Arrow size={14} strokeWidth={2.5} aria-hidden="true" />
        )}
        <span className="sr-only">
          {change > 0 ? "Up " : change < 0 ? "Down " : ""}
        </span>
        {percent.format(Math.abs(change))}%
      </span>
      <span>
        vs {period}
        <span className="sr-only"> up to the same time in IST</span>
      </span>
    </span>
  );
}

type MetricProps = {
  title: string;
  icon: LucideIcon;
  accent: string;
  value?: number;
  children: ReactNode;
};

function MetricCard({
  title,
  icon: Icon,
  accent,
  value,
  children,
}: MetricProps) {
  const loading = value === undefined;
  const size = value !== undefined && value >= 100_000
    ? "text-[1.375rem] min-[1360px]:text-2xl"
    : "text-[1.875rem] sm:text-[2.125rem]";
  return (
    <div className="min-w-0 grow basis-[46%] rounded-[14px] border border-[var(--line)] bg-white p-3 shadow-[0_2px_5px_var(--shadow)] sm:p-4 min-[880px]:basis-[30%] min-[1200px]:basis-[18%] min-[1200px]:px-3 xl:px-4 min-[1440px]:p-5">
      <dt className="text-sm font-semibold leading-5 text-[var(--muted)] min-[1360px]:text-[0.9375rem]">
        {title}
      </dt>
      <dd className="my-2 flex min-h-9 items-center justify-between gap-1.5 sm:my-2.5 sm:min-h-10">
        {loading ? (
          <span
            aria-hidden="true"
            className="h-7 w-16 rounded-md bg-stone-100 motion-safe:animate-pulse"
          />
        ) : (
          <strong className={`min-w-0 font-bold leading-none tracking-tight tabular-nums [overflow-wrap:anywhere] ${size}`}>
            {count.format(value)}
          </strong>
        )}
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-[10px] sm:size-9 ${accent}`}
        >
          <Icon aria-hidden="true" size={19} strokeWidth={1.85} />
        </span>
      </dd>
      <dd className="flex min-h-[22px] items-center text-xs leading-[18px] text-[var(--muted)] sm:text-[0.8125rem]">
        {loading ? (
          <span
            aria-hidden="true"
            className="h-3.5 w-4/5 max-w-32 rounded bg-stone-100 motion-safe:animate-pulse"
          />
        ) : (
          children
        )}
      </dd>
    </div>
  );
}

type SummaryProps = {
  summary: ContactEnquirySummary | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
};

export default function ContactEnquiriesSummary({
  summary,
  loading,
  failed,
  onRetry,
}: SummaryProps) {
  return (
    <section aria-labelledby="enquiry-summary-title" aria-busy={loading}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2
          id="enquiry-summary-title"
          className="text-lg font-semibold tracking-tight"
        >
          Summary
        </h2>
        <div
          role="status"
          className="flex items-center gap-1.5 text-xs text-[var(--muted)] sm:text-[0.8125rem]"
        >
          {loading && (
            <span className="sr-only">
              {summary ? "Refreshing summary" : "Loading summary"}
            </span>
          )}
          {summary && (
            <>
              <Clock3 aria-hidden="true" size={14} />
              <span>
                Last updated{" "}
                <time dateTime={summary.updatedAt}>
                  {updated.format(new Date(summary.updatedAt))} IST
                </time>
              </span>
            </>
          )}
        </div>
      </div>
      {(loading || summary) && (
        <dl className="flex flex-wrap gap-2.5 sm:gap-3 min-[1440px]:gap-4">
          <MetricCard
            title="Total Enquiries"
            icon={Inbox}
            accent="bg-blue-50 text-blue-700"
            value={summary?.total}
          >
            All types, all time
          </MetricCard>
          <MetricCard
            title="Today's Enquiries"
            icon={CalendarDays}
            accent="bg-emerald-50 text-emerald-700"
            value={summary?.today}
          >
            {summary && (
              <Comparison change={summary.todayChange} period="yesterday" />
            )}
          </MetricCard>
          <MetricCard
            title="Last 7 Days"
            icon={CalendarRange}
            accent="bg-violet-50 text-violet-700"
            value={summary?.lastSevenDays}
          >
            {summary && (
              <Comparison
                change={summary.lastSevenDaysChange}
                period="prior 7 days"
              />
            )}
          </MetricCard>
          <MetricCard
            title="Design Consultations"
            icon={PenTool}
            accent="bg-[var(--primary-soft)] text-maroon"
            value={summary?.designConsultations}
          >
            {summary &&
              (summary.consultationShare === null ? (
                "No enquiries yet"
              ) : (
                <span>
                  <strong className="font-semibold text-maroon">
                    {percent.format(summary.consultationShare)}%
                  </strong>{" "}
                  of all enquiries
                </span>
              ))}
          </MetricCard>
          <MetricCard
            title="Upcoming Events"
            icon={CalendarCheck}
            accent="bg-amber-50 text-amber-800"
            value={summary?.upcomingEvents}
          >
            30 days including today
          </MetricCard>
        </dl>
      )}
      {failed && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--error-line)] bg-[var(--error-soft)] px-4 py-2 text-sm text-[var(--error)]"
        >
          <CircleAlert aria-hidden="true" size={17} className="shrink-0" />
          <span>
            {summary
              ? "Couldn’t refresh the summary. Showing the last available figures."
              : "Couldn’t load the enquiry summary."}
          </span>
          <button
            type="button"
            className="ml-auto py-2 !font-semibold underline underline-offset-2"
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
