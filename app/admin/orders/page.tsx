import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import OrderShippingDashboard from "@/components/admin/OrderShippingDashboard";

export const dynamic = "force-dynamic";

export default function AdminOrdersPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/orders", searchParams, () => <OrderShippingDashboard canManageShipments />);
}
