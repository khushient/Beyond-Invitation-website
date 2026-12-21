import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import ItemDashboard from "@/components/admin/ItemDashboard";

export default function AdminPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin", searchParams, () => <ItemDashboard />);
}
