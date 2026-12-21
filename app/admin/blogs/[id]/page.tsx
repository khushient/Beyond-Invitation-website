import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import { notFound } from "next/navigation";
import BlogEditor from "@/components/admin/BlogEditor";
import { BLOG_UUID } from "@/lib/blog";
export default async function EditBlogPage({ params, searchParams }: { searchParams: AdminSearch; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return adminPage("/admin/blogs/" + encodeURIComponent(id), searchParams, () => {
    if (!BLOG_UUID.test(id)) notFound();
    return <BlogEditor id={id} />;
  });
}
