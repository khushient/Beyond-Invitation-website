export type ContactEnquirySummary = {
  total: number;
  today: number;
  todayChange: number | null;
  lastSevenDays: number;
  lastSevenDaysChange: number | null;
  designConsultations: number;
  consultationShare: number | null;
  upcomingEvents: number;
  updatedAt: string;
};

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isChange(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value >= -100)
  );
}

function isShare(value: unknown, total: number): value is number | null {
  if (total === 0) return value === null;
  return typeof value === "number" && value >= 0 && value <= 100;
}

/** Validate both RPC and HTTP responses. Only the listed aggregates may reach the browser. */
export function readContactEnquirySummary(
  value: unknown,
): ContactEnquirySummary {
  const {
    total,
    today,
    todayChange,
    lastSevenDays,
    lastSevenDaysChange,
    designConsultations,
    consultationShare,
    upcomingEvents,
    updatedAt,
  } = (value ?? {}) as Partial<ContactEnquirySummary>;
  if (
    !isCount(total) ||
    !isCount(today) ||
    !isCount(lastSevenDays) ||
    !isCount(designConsultations) ||
    !isCount(upcomingEvents) ||
    today > lastSevenDays ||
    lastSevenDays > total ||
    designConsultations > total ||
    upcomingEvents > total ||
    !isChange(todayChange) ||
    !isChange(lastSevenDaysChange) ||
    !isShare(consultationShare, total) ||
    typeof updatedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      updatedAt,
    ) ||
    !Number.isFinite(Date.parse(updatedAt))
  ) {
    throw new Error("Invalid enquiry summary.");
  }
  return {
    total,
    today,
    todayChange,
    lastSevenDays,
    lastSevenDaysChange,
    designConsultations,
    consultationShare,
    upcomingEvents,
    updatedAt,
  };
}
