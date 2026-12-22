import type { Lead } from "@/lib/enquiry-leads";

export type ContactEnquiry = {
  id: string;
  name: string;
  mobile: string;
  email: string;
  source: string;
  requirement: string;
  subRequirement: string;
  quantity: number | null;
  eventDate: string;
  budgetPerUnit: number | null;
  totalBudget: number | null;
  message: string;
  createdAt: string;
};

export type AdminEnquiry = ContactEnquiry & { lead: Lead };

export type ContactEnquiryPage = {
  enquiries: AdminEnquiry[];
  total: number;
  nextCursor: string | null;
};
