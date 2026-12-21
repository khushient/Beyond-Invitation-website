import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import AdminUsersDashboard from "@/components/admin/AdminUsersDashboard";

export default function AdminUsersPage({
  searchParams,
}: {
  searchParams: AdminSearch;
}) {
  return adminPage(
    "/admin/users",
    searchParams,
    () => <AdminUsersDashboard />,
    "super_admin",
  );
}
