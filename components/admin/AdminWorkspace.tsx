"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { BRAND_LOGO } from "@/lib/site-config";
import { BookOpen, LayoutGrid, Mail, MessageSquare, Network, Package, ShieldCheck, ShoppingCart, Truck } from "lucide-react";
import AdminUsersLink from "./AdminUsersLink";
import workspace from "./ItemDashboard.module.css";
import styles from "./OrderShipping.module.css";

export default function AdminWorkspace({ children, title = "Order shipping", users = false }: { children: ReactNode; title?: string; users?: boolean }) {
  return <div className={workspace.app}>
    <aside className={workspace.sidebar}>
      <Link href="/admin" className={workspace.brand}>
        <Image src={BRAND_LOGO.src} alt="" width={56} height={42} className={workspace.brandMark} />
        <span>Beyond Invitation<small>ADMIN WORKSPACE</small></span>
      </Link>
      <div className={workspace.sidebarLabel}>WORKSPACE</div>
      <Link href="/admin" className={workspace.navButton}><LayoutGrid size={18} />All items</Link>
      <Link href="/admin/blogs" className={workspace.navButton}><BookOpen size={18} />Blogs</Link>
      <Link href="/admin/orders" className={users ? workspace.navButton : workspace.navActive} aria-current={users ? undefined : "page"}><Package size={18} />Orders</Link>
      <Link href="/admin/order-help" className={workspace.navButton}><MessageSquare size={18} />Order help</Link>
      <Link href="/admin/contact-enquiries" className={workspace.navButton}><Mail size={18} />Contact enquiries</Link>
      <Link href="/admin/shopping-activity" className={workspace.navButton}><ShoppingCart size={18} aria-hidden="true" />Shopping activity</Link>
      <AdminUsersLink active={users} />
      <div className={workspace.sidebarLabel}>CHANNEL MANAGEMENT</div>
      <Link href="/admin/channels/google-merchant" className={workspace.navButton}><Network size={18} />Google Merchant Center</Link>
      <div className={workspace.sidebarNote}>{users ? <><ShieldCheck size={19} /><p>Only Super Admins can manage access.</p></> : <><Truck size={19} /><p>Prepare each paid order<br />for its next journey.</p></>}</div>
      <div className={workspace.adminLabel}>ADMIN WORKSPACE <span>/admin</span></div>
    </aside>
    <div className={workspace.workspace}>
      <header className={workspace.topbar}>
        <span>Workspace <span className={workspace.slash}>/</span> <strong>{title}</strong></span>
        <Link href="/account" className={styles.accountLink}>My account</Link>
      </header>
      <main className={`${workspace.content} ${styles.content}`}>{children}</main>
    </div>
  </div>;
}
