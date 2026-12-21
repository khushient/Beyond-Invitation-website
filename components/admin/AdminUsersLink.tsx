"use client";

import {
  createContext,
  useContext,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Users } from "lucide-react";
import styles from "./ItemDashboard.module.css";

const CanManageUsers = createContext(false);

export function AdminNavigation({
  canManageUsers,
  children,
}: {
  canManageUsers: boolean;
  children: ReactNode;
}) {
  return (
    <CanManageUsers.Provider value={canManageUsers}>
      {children}
    </CanManageUsers.Provider>
  );
}

export default function AdminUsersLink({
  active,
  onClick,
}: {
  active?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  if (!useContext(CanManageUsers)) return null;
  return (
    <Link
      href="/admin/users"
      prefetch={false}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={active ? styles.navActive : styles.navButton}
    >
      <Users size={18} aria-hidden="true" />
      Admin Users
    </Link>
  );
}
