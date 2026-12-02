"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Fuel,
  UserRoundPlus,
  History,
  CloudUpload,
  UserRound,
  LayoutDashboard,
  Receipt,
  Users,
  Trophy,
  CreditCard,
  Settings,
  ChartNoAxesCombined,
  ClipboardList,
  Tag,
  UserCog,
  ShieldCheck,
  Menu,
  X,
} from "lucide-react";
import { cx } from "./shared";
import { StatusPill } from "./feedback";
export function Brand({ surface = "Attendant" }: { surface?: string }) {
  return (
    <span className="wr-brand">
      <Image src="/design-system/mark.svg" alt="" width={28} height={28} />
      <span className="wr-brand-name">
        Whales Rewards
        {surface && <span className="wr-brand-surface">{surface}</span>}
      </span>
    </span>
  );
}
export function AppHeader({
  title,
  context,
  connection = "online",
  secondary = false,
  action,
}: {
  title: string;
  context?: ReactNode;
  connection?: "online" | "offline";
  secondary?: boolean;
  action?: ReactNode;
}) {
  return (
    <header className="wr-header">
      <div className="wr-header-top">
        <Brand />
        {action ?? (
          <StatusPill tone={connection} small>
            {connection === "online" ? "Online" : "Offline"}
          </StatusPill>
        )}
      </div>
      <h1 className={cx("wr-page-title", secondary && "wr-md")}>{title}</h1>
      {context && <div className="wr-context">{context}</div>}
    </header>
  );
}
export type NavLabel = "Sale" | "Register" | "History" | "Uploads" | "Account";
export type NavItem = { label: NavLabel; href: string };
const navIcons = {
  Sale: Fuel,
  Register: UserRoundPlus,
  History,
  Uploads: CloudUpload,
  Account: UserRound,
};
export function BottomNav({
  items,
  active,
  pending = 0,
}: {
  items: readonly NavItem[];
  active: NavLabel;
  pending?: number;
}) {
  return (
    <nav className="wr-nav" aria-label="Main">
      {items.map((item) => {
        const Icon = navIcons[item.label];
        return (
          <a
            key={item.label}
            href={item.href}
            aria-current={active === item.label ? "page" : undefined}
          >
            <Icon aria-hidden="true" strokeWidth={1.75} />
            {item.label}
            {item.label === "Uploads" && pending > 0 && (
              <span
                className="wr-badge"
                aria-label={`${pending} pending uploads`}
              >
                {pending}
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
}
export type SidebarItem = {
  label: string;
  href: string;
  count?: number;
  group?: string;
};
const sidebarIconsByHref: Record<string, typeof LayoutDashboard> = {
  "/admin": LayoutDashboard,
  "/admin/sales": Receipt,
  "/admin/customers": Users,
  "/admin/attendants": UserRound,
  "/admin/pumps": Fuel,
  "/admin/prices": Tag,
  "/admin/cards": CreditCard,
  "/admin/reports": ChartNoAxesCombined,
  "/admin/leaderboards": Trophy,
  "/admin/audit": ClipboardList,
  "/admin/settings": Settings,
  "/admin/users": UserCog,
  "/admin/roles": ShieldCheck,
};
const sidebarIconsByLabel: Record<string, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  sales: Receipt,
  customers: Users,
  attendants: UserRound,
  "station pumps": Fuel,
  pumps: Fuel,
  "product prices": Tag,
  prices: Tag,
  "loyalty cards": CreditCard,
  cards: CreditCard,
  reports: ChartNoAxesCombined,
  leaderboards: Trophy,
  "audit history": ClipboardList,
  audit: ClipboardList,
  settings: Settings,
  "admin users": UserCog,
  "admin users & roles": UserCog,
  users: UserCog,
  "roles & permissions": ShieldCheck,
  roles: ShieldCheck,
};
function sidebarIconFor(item: SidebarItem) {
  return (
    sidebarIconsByHref[item.href] ??
    sidebarIconsByLabel[item.label.trim().toLowerCase()] ??
    Settings
  );
}
function SidebarNavLinks({
  items,
  active,
  onNavigate,
}: {
  items: readonly SidebarItem[];
  active: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map((item, index) => {
        const Icon = sidebarIconFor(item);
        const previous = index > 0 ? items[index - 1] : undefined;
        const showDivider =
          Boolean(previous?.group) &&
          Boolean(item.group) &&
          previous?.group !== item.group;
        return (
          <Fragment key={item.label}>
            {showDivider && (
              <hr className="wr-nav-divider" aria-hidden="true" />
            )}
            <Link
              href={item.href}
              aria-current={active === item.label ? "page" : undefined}
              onClick={onNavigate}
            >
              <Icon aria-hidden="true" strokeWidth={1.75} />
              {item.label}
              {!!item.count && (
                <span
                  className="wr-count"
                  aria-label={`${item.count} records need attention`}
                >
                  {item.count}
                </span>
              )}
            </Link>
          </Fragment>
        );
      })}
    </>
  );
}
export function Sidebar({
  items,
  active,
  station,
  footer,
  drawerOnMobile = false,
}: {
  items: readonly SidebarItem[];
  active: string;
  station: string;
  footer?: ReactNode;
  drawerOnMobile?: boolean;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const drawerId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog?.open && typeof dialog.close === "function") dialog.close();
  }, [active]);
  const openDrawer = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open && typeof dialog.showModal === "function") {
      dialog.showModal();
    }
    setDrawerOpen(true);
  }, []);
  const closeDrawer = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open && typeof dialog.close === "function") {
      dialog.close();
    }
    setDrawerOpen(false);
  }, []);
  return (
    <>
      {drawerOnMobile && (
        <>
          <header className="wr-mobile-topbar">
            <Brand surface="Admin" />
            <button
              type="button"
              className="wr-mobile-menu-btn"
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={openDrawer}
            >
              <Menu aria-hidden="true" strokeWidth={1.75} />
              <span>Menu</span>
            </button>
          </header>
          <dialog
            ref={dialogRef}
            id={drawerId}
            className="wr-mobile-drawer"
            aria-label="Admin navigation"
            onClose={() => setDrawerOpen(false)}
            onClick={(e) => {
              if (e.target === dialogRef.current) closeDrawer();
            }}
          >
            <div className="wr-mobile-drawer-panel">
              <div className="wr-mobile-drawer-head">
                <Brand surface="Admin · Whales Energy" />
                <button
                  type="button"
                  className="wr-mobile-close-btn"
                  aria-label="Close menu"
                  onClick={closeDrawer}
                >
                  <X aria-hidden="true" strokeWidth={1.75} />
                </button>
              </div>
              <nav className="wr-navlist" aria-label="Admin">
                <SidebarNavLinks
                  items={items}
                  active={active}
                  onNavigate={closeDrawer}
                />
              </nav>
              <div className="wr-sidebar-foot">
                <b>{station}</b>
                <span>Single-station launch</span>
                {footer}
              </div>
            </div>
          </dialog>
        </>
      )}
      <aside className="wr-sidebar">
        <Brand surface="Admin · Whales Energy" />
        <nav className="wr-navlist" aria-label="Admin">
          <SidebarNavLinks items={items} active={active} />
        </nav>
        <div className="wr-sidebar-foot">
          <b>{station}</b>
          <span>Single-station launch</span>
          {footer}
        </div>
      </aside>
    </>
  );
}
