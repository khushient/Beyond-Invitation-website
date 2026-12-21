import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import OrderHelpDashboard from "@/components/admin/OrderHelpDashboard";

export const dynamic = "force-dynamic";

export default function AdminOrderHelpPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/order-help", searchParams, () => <OrderHelpDashboard />);
}
