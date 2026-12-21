import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import BlogDashboard from "@/components/admin/BlogDashboard";

export default function AdminBlogsPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/blogs", searchParams, () => <BlogDashboard />);
}
