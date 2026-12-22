import { NextResponse } from "next/server";
import { withAdminApi } from "@/lib/admin-auth";
import {
  contactEnquiryHeaders,
  getContactEnquirySummary,
} from "@/lib/contact-enquiries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async () => {
  return NextResponse.json(await getContactEnquirySummary(), {
    headers: contactEnquiryHeaders,
  });
});
