import { withAdminApi } from "@/lib/admin-auth";
import { leadErrorResponse, leadHistory } from "@/lib/admin/enquiry-leads";
import { contactEnquiryHeaders } from "@/lib/contact-enquiries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  try {
    const { id } = await context.params;
    const result = await leadHistory(id, new URL(request.url).searchParams.get("before"));
    return Response.json(result, { headers: contactEnquiryHeaders });
  } catch (error) {
    return leadErrorResponse(error);
  }
});
