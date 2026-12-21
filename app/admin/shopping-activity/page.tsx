import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import ShoppingActivityDashboard from "@/components/admin/ShoppingActivityDashboard";

export default function ShoppingActivityPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/shopping-activity", searchParams, () => <ShoppingActivityDashboard />);
}
