"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canAccess, type Module } from "@/lib/access";
import Image from "next/image";

type NavigationItem = { href: string; label: string; icon: string };
const groups: { label: string; items: NavigationItem[] }[] = [
  { label: "Sales", items: [{ href: "/sales", label: "Sales Orders", icon: "bag" }, { href: "/customers", label: "Customers", icon: "users-group-rounded" }] },
  { label: "Inventory", items: [{ href: "/inventory/products", label: "Products", icon: "box" }, { href: "/inventory/movements", label: "Stock Movements", icon: "delivery" }] },
  { label: "Purchasing", items: [{ href: "/purchasing", label: "Purchase Orders", icon: "clipboard-list" }, { href: "/suppliers", label: "Suppliers", icon: "buildings" }] },
  { label: "Finance", items: [{ href: "/finance/ledger", label: "General Ledger", icon: "wallet" }] },
  { label: "Reports", items: [{ href: "/reports/sales", label: "Sales Reports", icon: "chart-square" }, { href: "/reports/purchases", label: "Purchase Reports", icon: "bill-list" }, { href: "/reports/inventory", label: "Inventory Reports", icon: "chart" }] },
  { label: "Administration", items: [{ href: "/settings/users", label: "Users", icon: "users-group-two-rounded" }, { href: "/settings/audit", label: "Audit Log", icon: "clipboard-check" }, { href: "/settings", label: "Settings", icon: "settings" }] },
];

export default function Sidebar({ mobile = false, onNavigate, role }: { mobile?: boolean; onNavigate?: () => void; role?: string }) {
  const pathname = usePathname();
  function renderItem({ href, label, icon }: NavigationItem) {
    const active = href === "/settings" ? pathname === href : pathname === href || pathname.startsWith(href + "/") || (href === "/inventory/products" && pathname === "/inventory");
    return <Link key={href} href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={"flex items-center gap-3 rounded-md px-3 py-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-violet-400 motion-reduce:transition-none " + (active ? "bg-gray-200 text-black font-bold shadow-sm" : "text-black hover:bg-gray-200 hover:text-black dark:text-[#f5f5f5] dark:hover:bg-[#191919] dark:hover:text-[#f5f5f5]")}>
      <svg aria-hidden="true" className="size-5 shrink-0"><use href={`/icons/solar.svg#${icon}-${active ? "bold" : "linear"}`} /></svg><span>{label}</span>
    </Link>;
  }
  return <aside className={"sidebar-scroll bg-white text-black dark:bg-[#101010] dark:text-[#f5f5f5] " + (mobile ? "h-full w-full overflow-y-auto overscroll-contain" : "hidden border-r border-slate-200 dark:border-[#303030] lg:sticky lg:top-0 lg:block lg:h-svh lg:w-56 lg:shrink-0 lg:overflow-y-auto xl:w-60")}>
    <Link href="/dashboard" onClick={onNavigate} className="flex items-center gap-1.5 px-5 py-5 text-base font-bold tracking-tight"><Image src="/icons/nexora-logo.png" width={36} height={36} alt="" />Nexora</Link>
    <nav aria-label="Main navigation" className="grid gap-4 px-3 pb-5">
      <div>{renderItem({ href: "/dashboard", label: "Dashboard", icon: "widget" })}</div>
      {groups.filter(group => role && canAccess(role, (group.label === "Administration" ? "settings" : group.label.toLowerCase()) as Module)).map((group) => <div key={group.label}><p className="mb-1.5 px-3 text-[10px] font-semibold tracking-[1.2px] dark:text-white uppercase">{group.label}</p><div className="space-y-0.5">{group.items.filter(item => item.href !== "/settings/audit" || role === "ADMIN").map(renderItem)}</div></div>)}
    </nav>
  </aside>;
}
