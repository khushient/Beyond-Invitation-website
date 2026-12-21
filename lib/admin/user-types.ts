import type { UserRole } from "@/lib/admin-auth";

export const ADMIN_PAGE_SIZE = 20;
export type AccessAction = "grant" | "revoke";
export type AccountPreview = {
  id: string;
  name: string | null;
  email: string;
  verified: boolean;
  registeredAt: string | null;
  role: UserRole;
  legacy: boolean;
};
export type Administrator = AccountPreview & {
  adminSince: string | null;
  lastSignIn: string | null;
};
export type AccessEvent = {
  requestedAt: string;
  completedAt: string | null;
  actorId: string;
  targetId: string;
  targetEmail: string | null;
  actorEmail: string | null;
  action: AccessAction;
  previousRole: UserRole;
  newRole: UserRole;
  result: "pending" | "succeeded" | "failed" | "denied" | "unchanged";
};
export type AdminDirectory = {
  total: number;
  superAdmins: number;
  matching: number;
  users: Administrator[];
  history: AccessEvent[];
};
