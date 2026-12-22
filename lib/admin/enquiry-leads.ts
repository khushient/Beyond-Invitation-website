import "server-only";
import { requireAdmin, UUID } from "@/lib/admin-auth";
import { ContactEnquiryError, contactEnquiryHeaders } from "@/lib/contact-enquiries";
import {
  isLead, isStatus, LeadValidationError, validateLeadDetails, type HistoryPage, type Lead,
} from "@/lib/enquiry-leads";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

function id(value: unknown) {
  if (typeof value !== "string" || !UUID.test(value)) throw new ContactEnquiryError("Invalid enquiry or update reference.");
  return value;
}

export function leadErrorResponse(error: unknown) {
  const known = error instanceof ContactEnquiryError || error instanceof LeadValidationError;
  return Response.json(
    { error: known ? error.message : "Lead information is temporarily unavailable. Please try again." },
    { status: error instanceof ContactEnquiryError ? error.status : known ? 400 : 503, headers: contactEnquiryHeaders },
  );
}

export async function changeLeadStatus(enquiryId: string, body: Record<string, unknown>): Promise<Lead> {
  const actor = await requireAdmin();
  const { status, version, operationId, details } = body;
  if (Object.keys(body).some(key => !["status", "version", "operationId", "details"].includes(key)) ||
      !isStatus(status) || typeof version !== "number" || !Number.isInteger(version) || version < 0 || version >= 2147483647) {
    throw new ContactEnquiryError("Choose a valid status and reload the enquiry if its version is missing.");
  }
  const { data, error } = await getSupabaseAdminClient().rpc("website_enquiry_change_status", {
    p_enquiry: id(enquiryId), p_actor: actor.id, p_operation: id(operationId), p_version: version,
    p_status: status, p_details: validateLeadDetails(status, details),
  });
  if (error?.code === "23505" || data?.result === "conflict") {
    throw new ContactEnquiryError("This lead has changed. Reload the latest information before saving again.", 409);
  }
  if (data?.result === "missing") throw new ContactEnquiryError("This enquiry could not be found.", 404);
  if (data?.result === "invalid" || (error && ["23514","22023","22003","22007","22008"].includes(error.code))) {
    throw new ContactEnquiryError("Choose a different status. Closed leads require a reason and an active status to reopen.");
  }
  if (error || data?.result !== "saved" || !isLead(data.lead) || data.lead.status !== status || data.lead.version !== version + 1) {
    throw new Error("Status update could not be verified.");
  }
  return data.lead;
}

export async function leadHistory(enquiryId: string, before: string | null): Promise<HistoryPage> {
  await requireAdmin();
  if (before !== null && (!/^[1-9]\d{0,9}$/.test(before) || Number(before) > 2147483647)) {
    throw new ContactEnquiryError("Invalid status history page.");
  }
  const { data, error } = await getSupabaseAdminClient().rpc("website_enquiry_history", {
    p_enquiry: id(enquiryId), p_before: before === null ? null : Number(before),
  });
  if (error) throw new Error("Status history unavailable.");
  if (!data) throw new ContactEnquiryError("This enquiry could not be found.", 404);
  if (!isLead(data.lead) || !Array.isArray(data.entries) || !data.entries.every(isLead)) {
    throw new Error("Invalid status history.");
  }
  const entries = data.entries.slice(0, 25);
  return { lead: data.lead, entries, nextBefore: data.entries.length > 25 ? entries[24].version : null };
}
