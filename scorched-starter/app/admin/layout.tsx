"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { vulfMono } from "@/app/fonts";
import { clearAdminToken, getAdminToken, setAdminToken } from "@/lib/adminAuth";
import { AdminSessionProvider, type LocationKey, type Role } from "@/lib/adminSession";
import AdminSearch, { AdminSearchButton, useAdminSearchHotkey, type SearchablePage } from "@/components/admin/AdminSearch";
import clsx from "clsx";
import "./admin-theme.css";
import {
  ArrowLeft,
  BarChart2,
  Boxes,
  Briefcase,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Clock,
  FileText,
  GraduationCap,
  KanbanSquare,
  Landmark,
  Megaphone,
  UserRound,
  LogOut,
  Menu,
  Moon,
  Package,
  Palette,
  PenLine,
  Printer,
  Search,
  Share2,
  Sun,
  Tag,
  Users,
  Wrench,
  X,
} from "lucide-react";

// ── Nav config ────────────────────────────────────────────────────────────────

type NavPage = {
  href: string;
  label: string;
  icon: React.ElementType;
  // Former names, so search still finds a page by what it used to be called.
  also?: string;
};
type NavSection = { id: string; label: string; pages: NavPage[] };

const BOOKINGS: NavPage    = { href: "/admin/bookings",    label: "Bookings",           icon: ClipboardList };
const WAIVERS: NavPage     = { href: "/admin/waivers",     label: "Waivers",            icon: FileText };
const PRINT_QUEUE: NavPage = { href: "/admin/print-queue", label: "Print queue",        icon: Printer };
const REPAIRS: NavPage     = { href: "/admin/requests",    label: "Repairs & supplies", icon: Wrench, also: "Requests broken equipment low inventory" };
const MEMBERSHIPS: NavPage = { href: "/admin/memberships", label: "Memberships",        icon: Users };
const STAFF_CODES: NavPage = { href: "/admin/staff-codes", label: "Staff codes",        icon: Tag, also: "Bonuses discount" };

// Location logins only; the admin reaches it from the Inventory page.
const COUNT_STOCK: NavPage = { href: "/admin/inventory/count", label: "Count stock",       icon: Boxes, also: "Inventory" };

// The full admin's sidebar. Each page appears once, under the thing it is
// about, and section headings only open and close; they are never links.
const ADMIN_SECTIONS: NavSection[] = [
  { id: "daily", label: "Day to day", pages: [
    BOOKINGS,
    { href: "/admin/events", label: "Events", icon: CalendarDays },
    WAIVERS,
    PRINT_QUEUE,
    REPAIRS,
  ] },
  { id: "customers", label: "Customers", pages: [
    MEMBERSHIPS,
    { href: "/admin/courses",   label: "Courses",           icon: GraduationCap },
    { href: "/admin/customers", label: "Customer accounts", icon: UserRound },
  ] },
  { id: "marketing", label: "Marketing", pages: [
    { href: "/admin/marketing", label: "Emails & texts", icon: Megaphone, also: "Marketing campaigns subscribers sms" },
    { href: "/admin/social",    label: "Social media",   icon: Share2 },
  ] },
  { id: "money", label: "Reports", pages: [
    { href: "/admin/reporting",        label: "Reports",               icon: BarChart2, also: "Reporting" },
    { href: "/admin/accounting",       label: "Accounting",            icon: Landmark },
    { href: "/admin/reporting/inputs", label: "Targets", icon: PenLine, also: "Report inputs adjustments EBITDA" },
  ] },
  { id: "stock", label: "Stock & art", pages: [
    { href: "/admin/inventory", label: "Inventory",       icon: Boxes },
    { href: "/admin/products",  label: "Print sizes",     icon: Package, also: "Products dimensions" },
    { href: "/admin/artwork",   label: "Artwork on loan", icon: Palette },
  ] },
  { id: "team", label: "Team", pages: [
    { href: "/admin/projects", label: "Projects",     icon: KanbanSquare },
    STAFF_CODES,
    { href: "/admin/careers",  label: "Job openings", icon: Briefcase, also: "Careers" },
  ] },
  { id: "settings", label: "Settings", pages: [
    { href: "/admin/locations", label: "Hours & locations", icon: Clock, also: "Operations holidays closures capacity passwords" },
  ] },
];

// A location's login gets one short flat list. Staff codes shows for the
// location's manager only, never for the shared counter login.
const LOCATION_NAV: NavPage[] = [BOOKINGS, WAIVERS, PRINT_QUEUE, REPAIRS, COUNT_STOCK, MEMBERSHIPS, STAFF_CODES];
const LOCATION_PATHS = LOCATION_NAV.map((page) => page.href);

// The social media manager's login (role "marketing"). The API enforces the
// same list; this only keeps her on pages that will load.
const MARKETING_NAV: NavPage[] = [
  { href: "/admin/reporting/marketing", label: "Reports",   icon: BarChart2 },
  { href: "/admin/bookings",            label: "Bookings",  icon: ClipboardList },
  { href: "/admin/events",              label: "Events",    icon: CalendarDays },
  { href: "/admin/marketing",           label: "Marketing", icon: Megaphone },
  { href: "/admin/courses",             label: "Courses",   icon: GraduationCap },
];
const MARKETING_PATHS = MARKETING_NAV.map((item) => item.href);

function navSections(role: Role, manager: boolean): NavSection[] {
  if (role === "admin") return ADMIN_SECTIONS;
  if (role === "marketing") return [{ id: "marketing", label: "", pages: MARKETING_NAV }];
  return [{ id: "location", label: "", pages: LOCATION_NAV.filter((p) => p !== STAFF_CODES || manager) }];
}

// The one page to highlight: the longest match, so Targets
// (/admin/reporting/inputs) does not light up Reports as well.
function activeHref(sections: NavSection[], pathname: string | null): string | null {
  let best: string | null = null;
  for (const { href } of sections.flatMap((s) => s.pages)) {
    if ((pathname === href || pathname?.startsWith(`${href}/`)) && href.length > (best?.length ?? 0)) best = href;
  }
  return best;
}

// Every page the search palette can jump to, for this role.
function searchablePages(role: Role, manager: boolean): SearchablePage[] {
  return navSections(role, manager).flatMap((section) =>
    section.pages.map((page) => ({ ...page, section: section.label || undefined })),
  );
}
const LOCATION_NAME: Record<LocationKey, string> = { orem: "Orem", slc: "Salt Lake City" };

// ── Nav item ──────────────────────────────────────────────────────────────────

function NavItem({ page, active, onClick }: { page: NavPage; active: boolean; onClick?: () => void }) {
  const Icon = page.icon;
  return (
    <Link
      href={page.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "flex items-center gap-3 px-3 py-2.5 md:py-1.5 rounded-lg text-sm transition-colors",
        active
          ? "bg-[#884A20] text-white font-semibold"
          : "text-neutral-600 hover:bg-black/5 hover:text-neutral-900"
      )}
    >
      <Icon className="w-4 h-4 flex-shrink-0" />
      {page.label}
    </Link>
  );
}

// ── Nav sections ──────────────────────────────────────────────────────────────
//
// Sections open in place, the same way on desktop and in the mobile drawer.
// Which ones are open is remembered per device; opening a page also opens the
// section it lives in, so the current page is always visible in the list.

const OPEN_SECTIONS_KEY = "admin-nav-open";

function useOpenSections(activeSection: string | undefined) {
  const [open, setOpen] = useState<string[]>(["daily"]);

  useEffect(() => {
    let saved: string[] = ["daily"];
    try {
      const parsed = JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY) ?? "null");
      if (Array.isArray(parsed)) saved = parsed.filter((id) => typeof id === "string");
    } catch {}
    setOpen(activeSection && !saved.includes(activeSection) ? [...saved, activeSection] : saved);
  }, [activeSection]);

  const toggle = useCallback((id: string) => {
    setOpen((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try { localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  return [open, toggle] as const;
}

function NavSections({ sections, pathname, onNavClick }: { sections: NavSection[]; pathname: string | null; onNavClick?: () => void }) {
  const active = activeHref(sections, pathname);
  const activeSection = sections.find((s) => s.pages.some((p) => p.href === active))?.id;
  const [open, toggle] = useOpenSections(activeSection);

  return (
    <div className="space-y-1">
      {sections.map((section) => {
        const expanded = !section.label || open.includes(section.id);
        const listId = `admin-nav-${section.id}`;
        return (
          <div key={section.id}>
            {section.label && (
              <button
                type="button"
                onClick={() => toggle(section.id)}
                aria-expanded={expanded}
                aria-controls={listId}
                className={clsx(
                  "flex w-full items-center justify-between rounded-lg px-3 py-2.5 md:py-2 text-left text-sm font-semibold transition-colors hover:bg-black/5",
                  section.id === activeSection ? "text-[#884A20]" : "text-neutral-900"
                )}
              >
                {section.label}
                <ChevronDown className={clsx("w-3.5 h-3.5 text-neutral-400 transition-transform", expanded && "rotate-180")} />
              </button>
            )}
            <div id={listId} hidden={!expanded} className={clsx("space-y-0.5", section.label && "pb-2")}>
              {section.pages.map((page) => (
                <NavItem key={page.href} page={page} active={page.href === active} onClick={onNavClick} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Sidebar content (shared between desktop and mobile drawer) ────────────────

function SidebarContent({
  pathname,
  role,
  manager,
  location,
  onLogout,
  onNavClick,
  onSearch,
  theme,
  onToggleTheme,
}: {
  pathname: string | null;
  role: Role;
  manager: boolean;
  location: LocationKey | null;
  onLogout: () => void;
  onNavClick?: () => void;
  onSearch: () => void;
  theme: AdminTheme;
  onToggleTheme: () => void;
}) {
  return (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="px-4 pt-6 pb-4 border-b border-black/8">
        <p className={clsx(vulfMono.className, "text-sm font-bold text-[#884A20] tracking-wide")}>
          Scorched Studio
        </p>
        <p className={clsx(vulfMono.className, "text-[10px] uppercase tracking-widest text-neutral-400 mt-0.5")}>
          {role === "marketing" ? "Marketing" : location ? `${LOCATION_NAME[location]}${manager ? " · Manager" : ""}` : "Admin"}
        </p>
        <Link
          href="/"
          onClick={onNavClick}
          className={clsx(
            vulfMono.className,
            "mt-3 inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-neutral-400 hover:text-[#884A20] transition-colors"
          )}
        >
          <ArrowLeft className="w-3 h-3" />
          Back to site
        </Link>
        <AdminSearchButton onClick={onSearch} className="mt-4" />
      </div>

      {/* Nav links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <NavSections sections={navSections(role, manager)} pathname={pathname} onNavClick={onNavClick} />
      </nav>

      {/* Theme + log out */}
      <div className="px-3 pt-3 pb-5 border-t border-black/8 space-y-0.5">
        <button
          onClick={onToggleTheme}
          className={clsx(
            vulfMono.className,
            "flex items-center gap-2 px-3 py-2 w-full rounded-lg text-xs text-neutral-400 hover:text-neutral-700 hover:bg-black/5 transition-colors"
          )}
        >
          {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
        <button
          onClick={onLogout}
          className={clsx(
            vulfMono.className,
            "flex items-center gap-2 px-3 py-2 w-full rounded-lg text-xs text-neutral-400 hover:text-neutral-700 hover:bg-black/5 transition-colors"
          )}
        >
          <LogOut className="w-3.5 h-3.5" />
          Log out
        </button>
      </div>
    </div>
  );
}

// ── Authenticated shell ────────────────────────────────────────────────────────

function AdminShell({
  children,
  role,
  manager,
  location,
  onLogout,
  theme,
  onToggleTheme,
}: {
  children: React.ReactNode;
  role: Role;
  manager: boolean;
  location: LocationKey | null;
  onLogout: () => void;
  theme: AdminTheme;
  onToggleTheme: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => {
    setDrawerOpen(false);
    setSearchOpen(true);
  }, []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useAdminSearchHotkey(openSearch);
  const pages = useMemo(() => searchablePages(role, manager), [role, manager]);

  // Close drawer on route change
  useEffect(() => { setDrawerOpen(false); }, [pathname]);

  // Nav hides Admin-tier links for location accounts, but that's cosmetic —
  // this catches direct navigation to an Admin-only URL. The real boundary
  // is server-side (requireAdmin() in each API route); this is just so a
  // location account doesn't land on a broken/empty admin-only page.
  useEffect(() => {
    if (role === "marketing" && pathname && !MARKETING_PATHS.some((p) => pathname.startsWith(p))) {
      router.replace("/admin/reporting/marketing");
      return;
    }
    if (role === "location" && pathname && !LOCATION_PATHS.some((p) => pathname.startsWith(p))) {
      router.replace("/admin/bookings");
    }
  }, [role, pathname, router]);

  return (
    <>
      {/* ── Desktop sidebar — full height: the public header hides on /admin,
          so there's no offset to leave room for. */}
      <aside className="hidden md:flex flex-col fixed top-0 left-0 h-screen w-56 bg-white border-r border-black/10 z-30 overflow-hidden">
        <SidebarContent pathname={pathname} role={role} manager={manager} location={location} onLogout={onLogout} onSearch={openSearch} theme={theme} onToggleTheme={onToggleTheme} />
      </aside>

      {/* ── Mobile top bar */}
      <div className="md:hidden flex items-center gap-3 px-4 py-3 border-b border-black/10 bg-white sticky top-0 z-20">
        <button
          onClick={() => setDrawerOpen(true)}
          className="p-1.5 rounded-lg hover:bg-black/5 -ml-1.5"
          aria-label="Open admin menu"
        >
          <Menu className="w-5 h-5 text-neutral-600" />
        </button>
        <p className={clsx(vulfMono.className, "flex-1 text-[11px] uppercase tracking-widest text-neutral-400 font-semibold")}>
          Admin
        </p>
        <button
          onClick={openSearch}
          className="p-1.5 rounded-lg hover:bg-black/5 -mr-1.5"
          aria-label="Search"
        >
          <Search className="w-5 h-5 text-neutral-600" />
        </button>
      </div>

      {/* ── Mobile drawer */}
      {drawerOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
          />
          {/* Panel */}
          <aside className="absolute top-0 left-0 h-full w-64 bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-end px-3 py-3 border-b border-black/10">
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg hover:bg-black/5"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarContent
                pathname={pathname}
                role={role}
                manager={manager}
                location={location}
                onLogout={onLogout}
                onNavClick={() => setDrawerOpen(false)}
                onSearch={openSearch}
                theme={theme}
                onToggleTheme={onToggleTheme}
              />
            </div>
          </aside>
        </div>
      )}

      {/* ── Page content — offset right of sidebar on desktop */}
      <div className="md:ml-56">
        {/* Pages read ?q= (set by search results) through useSearchParams,
            which needs a Suspense boundary above it to build. */}
        <Suspense fallback={null}>{children}</Suspense>
      </div>

      <AdminSearch open={searchOpen} onClose={closeSearch} pages={pages} />
    </>
  );
}

// ── Theme ─────────────────────────────────────────────────────────────────────

// Dark mode is a per-device choice, kept in localStorage. The admin layout puts
// it on <html> as data-admin-theme (admin-theme.css reads that) and takes it
// off again on the way out, so the public site always renders light.
type AdminTheme = "light" | "dark";
const THEME_KEY = "admin-theme";

function useAdminTheme(): [AdminTheme, () => void] {
  const [theme, setTheme] = useState<AdminTheme>("light");

  // Layout effect so the saved theme is on <html> before the first paint.
  useLayoutEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch {}
    if (saved === "dark") setTheme("dark");
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.dataset.adminTheme = "dark";
    else delete root.dataset.adminTheme;
    return () => { delete root.dataset.adminTheme; };
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try { localStorage.setItem(THEME_KEY, next); } catch {}
      return next;
    });
  }, []);

  return [theme, toggle];
}

// ── Root admin layout ─────────────────────────────────────────────────────────

const inputCls =
  "rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const [authed, setAuthed] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<Role>("admin");
  const [location, setLocation] = useState<LocationKey | null>(null);
  const [manager, setManager] = useState(false);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [theme, toggleTheme] = useAdminTheme();

  useEffect(() => {
    const saved = getAdminToken();
    if (!saved) { setInitialized(true); return; }
    // Validate against the server rather than trusting that a token is
    // present — a token signed with a rotated secret, or one that's simply
    // expired, must not render the shell only to 401 on every API call.
    fetch("/api/admin/session", { headers: { Authorization: `Bearer ${saved}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((session) => {
        if (session) {
          setToken(saved);
          setRole(session.role);
          setLocation(session.location);
          setManager(!!session.manager);
          setAuthed(true);
        } else {
          clearAdminToken();
        }
      })
      .catch(() => clearAdminToken())
      .finally(() => setInitialized(true));
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    const res = await fetch("/api/admin/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      setAuthError("Incorrect password.");
      setAuthLoading(false);
      return;
    }
    const session = await res.json();
    setAdminToken(session.token, remember);
    setToken(session.token);
    setRole(session.role);
    setLocation(session.location);
    setManager(!!session.manager);
    setAuthed(true);
    setAuthLoading(false);
  }

  function handleLogout() {
    clearAdminToken();
    setAuthed(false);
    setToken(null);
    setPassword("");
  }

  if (!initialized) return null;

  if (!authed) {
    return (
      <section className="container-px py-20 max-w-sm mx-auto">
        <p className="eyebrow text-brand mb-2">Admin</p>
        <h1 className="h2 font-bold mb-8">Login</h1>
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Password</label>
            <input
              type="password"
              className={`${inputCls} w-full py-3`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
            {authError && <p className="text-sm text-red-600 mt-1">{authError}</p>}
          </div>
          <label className="flex items-center gap-2 text-sm text-neutral-600 select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-black/20"
            />
            Remember this device
          </label>
          <button
            type="submit"
            disabled={authLoading}
            className={`${vulfMono.className} w-full rounded-xl bg-[#519A70] py-3 text-sm tracking-[0.2em] text-white font-semibold hover:opacity-90 disabled:opacity-60`}
          >
            {authLoading ? "Checking…" : "LOG IN"}
          </button>
        </form>
      </section>
    );
  }

  return (
    <AdminSessionProvider value={{ token: token!, role, location, manager }}>
      <AdminShell role={role} manager={manager} location={location} onLogout={handleLogout} theme={theme} onToggleTheme={toggleTheme}>
        {children}
      </AdminShell>
    </AdminSessionProvider>
  );
}
