import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import BlogEditor from "@/components/admin/BlogEditor";

export default function NewBlogPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/blogs/new", searchParams, () => <BlogEditor />);
}
