import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import GoogleMerchantDashboard from "@/components/admin/GoogleMerchantDashboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default function GoogleMerchantPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/channels/google-merchant", searchParams, () => <GoogleMerchantDashboard />);
}
