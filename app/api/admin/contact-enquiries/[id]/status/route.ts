import { withAdminApi } from "@/lib/admin-auth";
import { changeLeadStatus, leadErrorResponse } from "@/lib/admin/enquiry-leads";
import { ContactEnquiryError, contactEnquiryHeaders, readContactEnquiryBody } from "@/lib/contact-enquiries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = withAdminApi(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      throw new ContactEnquiryError("Open this website to update a lead.", 403);
    }
    const { id } = await context.params;
    const lead = await changeLeadStatus(id, await readContactEnquiryBody(request));
    return Response.json({ lead }, { headers: contactEnquiryHeaders });
  } catch (error) {
    return leadErrorResponse(error);
  }
});
