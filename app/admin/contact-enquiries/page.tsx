import { adminPage, type AdminSearch } from "@/lib/admin/page-access";
import ContactEnquiriesDashboard from "@/components/admin/ContactEnquiriesDashboard";

export const dynamic = "force-dynamic";

export default function AdminContactEnquiriesPage({ searchParams }: { searchParams: AdminSearch }) {
  return adminPage("/admin/contact-enquiries", searchParams, () => <ContactEnquiriesDashboard />);
}
