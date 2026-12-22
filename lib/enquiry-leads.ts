import { DESIGN_CONSULTATION_REQUIREMENT } from "@/lib/design-consultation";

export const requirements = [DESIGN_CONSULTATION_REQUIREMENT, "Rakhi Packaging Item", "Sagun Envelopes", "Wedding Cards"];
export const statuses = {
  new: "New", contacted: "Contacted", interested: "Interested",
  quotation_sent: "Quotation Sent", converted: "Converted", lost: "Lost",
} as const;
export type LeadStatus = keyof typeof statuses;
export const statusOptions = Object.keys(statuses) as LeadStatus[];
export const leadFilters = { all: "All Leads", active: "Active Leads", ...statuses, unreviewed: "Unreviewed" };
export type LeadFilter = keyof typeof leadFilters;
export const channels = {
  website: "Website", whatsapp: "WhatsApp", phone: "Phone Call", showroom: "Showroom Visit",
  wholesale: "Wholesale / Dealer", other: "Other",
};
export const lossReasons = {
  price: "Price Too High", budget: "Budget Mismatch", design: "Design Not Available", stock: "Product Out of Stock",
  minimum_quantity: "Minimum Order Quantity Issue", delivery: "Delivery Timeline Issue",
  purchased_elsewhere: "Customer Purchased Elsewhere", not_responding: "Customer Not Responding",
  event_cancelled: "Event Cancelled", event_postponed: "Event Postponed", invalid_contact: "Invalid Contact Details",
  duplicate: "Duplicate Enquiry", not_interested: "Customer No Longer Interested", other: "Other",
};

export type LeadDetails = {
  remarks?: string;
  reopenReason?: string;
  quotationAmount?: number;
  quotationReference?: string;
  quotationDate?: string;
  orderReference?: string;
  conversionValue?: number;
  conversionDate?: string;
  conversionChannel?: keyof typeof channels;
  lostReason?: keyof typeof lossReasons;
};
export type Lead = {
  status: LeadStatus | null;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
  details: LeadDetails;
};
export type LeadChange = Lead & { previousStatus: LeadStatus | null; status: LeadStatus; updatedAt: string; updatedBy: string };
export type HistoryPage = { lead: Lead; entries: LeadChange[]; nextBefore: number | null };

export function isStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && Object.hasOwn(statuses, value);
}
export function isClosed(status: Lead["status"]) {
  return status === "lost" || status === "converted";
}
export function matchesStatus(filter: LeadFilter, status: Lead["status"]) {
  return filter === "all" || filter === status || (filter === "unreviewed" && status === null) ||
    (filter === "active" && status !== null && !isClosed(status));
}
export function isLead(value: unknown): value is Lead {
  const lead = value as Partial<Lead> | null;
  return !!lead && (lead.status === null || isStatus(lead.status)) &&
    typeof lead.version === "number" && Number.isSafeInteger(lead.version) && lead.version >= 0 &&
    (lead.updatedAt === null ? lead.status === null : typeof lead.updatedAt === "string" && Number.isFinite(Date.parse(lead.updatedAt))) &&
    (lead.updatedBy === null ? lead.version === 0 : typeof lead.updatedBy === "string") &&
    !!lead.details && typeof lead.details === "object" && !Array.isArray(lead.details);
}
export function todayIST() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export class LeadValidationError extends Error {}

function text(value: unknown, label: string, limit: number) {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new LeadValidationError("Enter a valid " + label + " of up to " + limit.toLocaleString("en-IN") + " characters.");
  }
  return value.trim() || undefined;
}
export function leadAmount(value: unknown) {
  if (value === undefined || value === "") return undefined;
  if ((typeof value !== "string" && typeof value !== "number") || !/^\d{1,13}(\.\d{1,2})?$/.test(String(value))) {
    throw new LeadValidationError("Enter a non-negative INR amount with up to 13 digits and two decimal places.");
  }
  return Number(value);
}
function calendarDate(value: unknown) {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new LeadValidationError("Choose a valid calendar date.");
  }
  return value;
}
function choice<T extends object>(options: T, value: unknown, message: string) {
  if (typeof value !== "string" || !Object.hasOwn(options, value)) throw new LeadValidationError(message);
  return value as keyof T;
}

/** One field allowlist and normalization path for the editor and the API. */
export function validateLeadDetails(status: LeadStatus, input: unknown): LeadDetails {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new LeadValidationError("Invalid lead details.");
  const values = input as Record<string, unknown>;
  const details: LeadDetails = {
    remarks: text(values.remarks, "remark", 2000),
    reopenReason: text(values.reopenReason, "reopening reason", 500),
  };
  if (status === "quotation_sent") {
    details.quotationAmount = leadAmount(values.quotationAmount);
    details.quotationReference = text(values.quotationReference, "quotation reference", 100);
    details.quotationDate = calendarDate(values.quotationDate);
  } else if (status === "converted") {
    details.orderReference = text(values.orderReference, "order reference", 100);
    details.conversionValue = leadAmount(values.conversionValue);
    details.conversionDate = calendarDate(values.conversionDate);
    if (!details.conversionDate || details.conversionDate > todayIST()) {
      throw new LeadValidationError("Choose a conversion date on or before today in India.");
    }
    details.conversionChannel = choice(channels, values.conversionChannel, "Choose a conversion channel.");
  } else if (status === "lost") {
    details.lostReason = choice(lossReasons, values.lostReason, "Choose a loss reason.");
    if (details.lostReason === "other" && !details.remarks) {
      throw new LeadValidationError("Explain the loss in Status remarks.");
    }
  }
  if (Object.keys(values).some(key => !Object.hasOwn(details, key))) throw new LeadValidationError("Unexpected fields for this status.");
  if (Object.hasOwn(values, "reopenReason") && (!details.reopenReason || isClosed(status))) {
    throw new LeadValidationError("Enter a reason and choose an active status to reopen a lead.");
  }
  return details;
}
