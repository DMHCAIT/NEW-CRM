"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import {
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type MouseEvent, type SyntheticEvent } from "react";
import { navigationItems } from "@/lib/navigation";
import { RolePreviewContext } from "@/components/role-preview-context";
import { LeadFilterStateProvider } from "@/components/lead-filter-state";
import type { CurrentUser } from "@/lib/types";
import { apiRequest, clearApiReadCache, errorMessage, prefetchApiRead, subscribeApiWrites } from "@/lib/crm-data";
import { GlobalLeadSearch } from "@/components/global-lead-search";
import { NotificationBell } from "@/components/notification-bell";
import { CallReminderProvider } from "@/components/call-reminder-popups";
import { SectionLoading } from "@/components/section-loading";
import { loadLeadDetailData } from "@/lib/live-leads-client";
import { leadReturnDestination } from "@/lib/lead-return";
import { sectionReadPaths } from "@/lib/section-preparation";
import { finishLeavingLeadAssignments, finishStageAssignmentsOnUnload, hasLeavingLeadWork, initializeStageAssignments, subscribeStageAssignments } from "@/lib/lead-stage-assignment";

function isLeadReturnQuery(url: URL) {
  return [...url.searchParams.keys()].length === 1 && Boolean(leadReturnDestination(url.searchParams.get("returnTo")));
}

export function AppShell({ children, user }: { children: React.ReactNode; user: CurrentUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [destination, setDestination] = useState("");
  const [navigating, startNavigation] = useTransition();
  const [assignmentError, setAssignmentError] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const preparedDetails = useRef(new Map<string, number>());
  const preparedSections = useRef(new Map<string, number>());
  const sectionIntentTimer = useRef<number | null>(null);
  const failedAssignmentNavigation = useRef<URL | null>(null);
  function cancelSectionIntent() {
    if (sectionIntentTimer.current !== null) window.clearTimeout(sectionIntentTimer.current);
    sectionIntentTimer.current = null;
  }
  function scheduleSectionIntent(href: string) {
    cancelSectionIntent();
    sectionIntentTimer.current = window.setTimeout(() => {
      sectionIntentTimer.current = null;
      void prefetchSection(href);
    }, 150);
  }
  function prefetchSection(href: string, prepareRoute = true) {
    cancelSectionIntent();
    const preparedAt = preparedSections.current.get(href);
    if (prepareRoute && href !== "/admin/login-activity"
      && (preparedAt === undefined || Date.now() - preparedAt >= 25000)) {
      router.prefetch(href, { kind: PrefetchKind.FULL });
      preparedSections.current.set(href, Date.now());
    }
    const leadSection = href === "/leads";
    const detail = /^\/leads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(href);
    if (detail) {
      void loadLeadDetailData(`/api${href}?section=overview`, { maxAgeMs: 30000 }).catch(error => {
        setAccountError(errorMessage(error, "Could not prepare lead details. Open the lead to retry."));
      });
    }
    const dataPaths = user && (href !== "/leads" || user.permissions.includes("leads.view")) ? sectionReadPaths(href, user) : [];
    return Promise.all(dataPaths.map(dataPath => {
      const read = leadSection || href === "/pipeline" || href === "/notifications"
        ? apiRequest(dataPath, { maxAgeMs: href === "/notifications" ? 15000 : 30000 })
        : prefetchApiRead(dataPath);
      return read.catch((error) => {
        setAccountError(errorMessage(error, "Could not prepare section data. Open the section to retry."));
      });
    }));
  }
  function prepareDetail(event: SyntheticEvent<HTMLDivElement>) {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin || (url.search && !isLeadReturnQuery(url)) || url.pathname === pathname
      || !/^\/leads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.pathname)) return;
    const route = `${url.pathname}${url.search}`;
    const preparedAt = preparedDetails.current.get(route);
    if (preparedAt !== undefined && Date.now() - preparedAt < 5000) return;
    if (preparedDetails.current.size >= 30) preparedDetails.current.delete(preparedDetails.current.keys().next().value!);
    preparedDetails.current.set(route, Date.now());
    router.prefetch(route, { kind: PrefetchKind.FULL });
    prefetchSection(url.pathname, false);
  }
  async function navigate(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    event.preventDefault();
    await navigateTo(url);
  }
  async function navigateTo(url: URL) {
    cancelSectionIntent();
    try {
      if (hasLeavingLeadWork(url.pathname)) await finishLeavingLeadAssignments(url.pathname);
    } catch (error) {
      failedAssignmentNavigation.current = url;
      setAssignmentError(errorMessage(error, "Could not finish lead assignment. Retry before leaving this lead."));
      return;
    }
    failedAssignmentNavigation.current = null;
    setAssignmentError("");
    setMobileOpen(false);
    setAccountError("");
    setDestination(url.pathname);
    // Start data and routing together, including clicks without hover or focus.
    if (!url.search || (/^\/leads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.pathname) && isLeadReturnQuery(url))) prefetchSection(url.pathname, false);
    startNavigation(() => router.push(`${url.pathname}${url.search}${url.hash}`));
  }
  const permissionKey = user?.permissions.join(",");
  // Clear identity-bound data before child effects start their initial reads.
  useLayoutEffect(() => {
    clearApiReadCache(); preparedSections.current.clear(); preparedDetails.current.clear();
    return cancelSectionIntent;
  }, [user?.id, permissionKey]);
  useEffect(() => {
    const unsubscribeStarted = subscribeApiWrites(() => {
      preparedSections.current.clear(); preparedDetails.current.clear();
    });
    const unsubscribeCompleted = subscribeApiWrites(() => {
      router.refresh();
    }, "completed");
    return () => { unsubscribeStarted(); unsubscribeCompleted(); };
  }, [router]);
  useEffect(() => {
    if (!user) return;
    const record = () => {
      if (document.visibilityState === "visible") {
        fetch("/api/auth/activity", { method: "POST" }).then(async (response) => {
          if (response.status === 401) { clearApiReadCache(); window.location.assign("/login"); return; }
          if (!response.ok) {
            const payload = await response.json();
            throw new Error(payload.error ?? "Session activity could not be recorded.");
          }
        }).catch((error) => setAccountError(errorMessage(error, "Session activity could not be recorded.")));
      }
    };
    const interval = window.setInterval(record, 60000);
    document.addEventListener("visibilitychange", record);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", record); };
  }, [user]);
  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);
  useEffect(() => {
    if (!user) return;
    initializeStageAssignments(user.id);
    const finish = () => {
      if (failedAssignmentNavigation.current) return;
      void finishLeavingLeadAssignments(pathname).then(() => setAssignmentError(""))
        .catch(error => setAssignmentError(errorMessage(error, "Could not finish lead assignment. Please retry.")));
    };
    const unsubscribe = subscribeStageAssignments(finish);
    finish();
    window.addEventListener("online", finish);
    window.addEventListener("focus", finish);
    window.addEventListener("pagehide", finishStageAssignmentsOnUnload);
    return () => {
      unsubscribe();
      window.removeEventListener("online", finish);
      window.removeEventListener("focus", finish);
      window.removeEventListener("pagehide", finishStageAssignmentsOnUnload);
    };
  }, [user?.id, pathname]);
  if (!user) return <>{children}</>;
  const previewRole = user.profile.role;
  const initials = user.profile.fullName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  const visibleItems = navigationItems.filter((item) => (!item.permission || user.permissions.includes(item.permission) || item.href === "/deals")
    && (item.href !== "/deals" || ["counselor", "team_lead", "manager", "accounts", "admin", "super_admin"].includes(previewRole))
    && (item.href !== "/admin/login-activity" || previewRole === "admin" || previewRole === "super_admin"));
  const workspaceItems = visibleItems.filter((item) => item.group === "workspace");
  const manageItems = visibleItems.filter((item) => item.group === "manage");

  return (
    <RolePreviewContext.Provider value={previewRole}>
    <LeadFilterStateProvider key={user.id}>
    <CallReminderProvider key={user.id}>
    <div className={`app-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`} onClickCapture={navigate} onMouseOverCapture={prepareDetail} onFocusCapture={prepareDetail} onTouchStartCapture={prepareDetail}>
      <a className="skip-navigation" href="#workspace-content">Skip to content</a>
      {mobileOpen && (
        <button
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside id="workspace-sidebar" className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`} aria-label="Workspace sidebar">
        <div className="brand">
          <div>
            <div className="brand-name">IBMP</div>
            <div className="brand-caption">ADMISSIONS CRM</div>
          </div>
          <button className="icon-button sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">A</div>
          <div className="workspace-copy">
            <strong>Admissions team</strong>
            <span>Growth workspace</span>
          </div>
        </div>

        <nav id="workspace-navigation" className="side-nav" aria-label="Main navigation">
          {workspaceItems.length > 0 && <div className="nav-label">WORKSPACE</div>}
          {workspaceItems.map((item) => {
            const Icon = item.icon;
            const active = isActiveRoute(item.href, navigating ? destination : pathname);
            return (
              <Link
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={item.href}
                prefetch={false}
                onMouseEnter={() => scheduleSectionIntent(item.href)}
                onMouseLeave={cancelSectionIntent}
                onFocus={() => prefetchSection(item.href)}
                onTouchStart={() => prefetchSection(item.href)}
                aria-current={active ? "page" : undefined}
                key={item.href}
                onClick={() => setMobileOpen(false)}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </Link>
            );
          })}

          {manageItems.length > 0 && <div className="nav-label nav-label-spaced">MANAGE</div>}
          {manageItems.map((item) => {
            const Icon = item.icon;
            const active = isActiveRoute(item.href, navigating ? destination : pathname);
            return (
              <Link
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={item.href}
                prefetch={false}
                onMouseEnter={() => scheduleSectionIntent(item.href)}
                onMouseLeave={cancelSectionIntent}
                onFocus={() => prefetchSection(item.href)}
                onTouchStart={() => prefetchSection(item.href)}
                aria-current={active ? "page" : undefined}
                key={item.href}
                onClick={() => setMobileOpen(false)}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="profile-card">
            <div className="avatar avatar-navy">{initials}</div>
            <div className="profile-copy">
              <strong title={user.profile.fullName}>{user.profile.fullName}</strong>
              <span>{previewRole.replace(/_/g, " ")}</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="workspace-navigation">
            <Menu size={20} />
          </button>
          <div className="breadcrumb"><button type="button" className="icon-button sidebar-toggle" onClick={() => setSidebarCollapsed(value => !value)}
            aria-label={sidebarCollapsed ? "Open sidebar" : "Close sidebar"} title={sidebarCollapsed ? "Open sidebar" : "Close sidebar"}
            aria-expanded={!sidebarCollapsed} aria-controls="workspace-sidebar"><Menu size={20} /></button><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{pageName(navigating ? destination : pathname)}</strong></div>
          <div className="topbar-actions">
            {user.permissions.includes("leads.view") && <GlobalLeadSearch />}
            <NotificationBell key={user.id} userId={user.id} />
            <div className="topbar-divider" />
            <button className="topbar-user" aria-label="Sign out" disabled={signingOut} onClick={async () => {
              setSigningOut(true);
              try { await finishLeavingLeadAssignments("/login"); await apiRequest("/api/auth/logout", { method: "POST" }); window.location.assign("/login"); }
              catch (error) { setAccountError(errorMessage(error, "Sign-out failed.")); setSigningOut(false); }
            }}>
              <span className="avatar avatar-small">{initials}</span>
              <LogOut size={16} />
            </button>
          </div>
        </header>
        <main id="workspace-content" className="page-content" tabIndex={-1} aria-busy={navigating}>
          {accountError && <p className="form-error" role="alert">{accountError}</p>}
          {assignmentError && <p className="form-error" role="alert">{assignmentError} <button type="button" className="text-link" onClick={() => {
            if (failedAssignmentNavigation.current) { void navigateTo(failedAssignmentNavigation.current); return; }
            void finishLeavingLeadAssignments(pathname).then(() => setAssignmentError(""))
              .catch(error => setAssignmentError(errorMessage(error, "Could not finish lead assignment. Please retry.")));
          }}>Retry assignment</button></p>}
          {navigating && (destination === "/leads" || destination.startsWith("/leads/")
            ? <SectionLoading title={pageName(destination)} />
            : <div className="navigation-progress" role="status" aria-label={`Opening ${pageName(destination)}`}>{pageName(destination)}…</div>)}
          <div className="section-content" hidden={navigating} inert={navigating}>{children}</div>
        </main>
      </div>
    </div>
    </CallReminderProvider>
    </LeadFilterStateProvider>
    </RolePreviewContext.Provider>
  );
}

function isActiveRoute(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  if (href === "/leads") return pathname === "/leads" || (pathname.startsWith("/leads/") && pathname !== "/leads/import");
  if (href === "/settings") return pathname === "/settings";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function pageName(pathname: string) {
  if (pathname === "/") return "Dashboard";
  if (pathname === "/leads/import") return "Import leads";
  if (pathname === "/leads/new") return "New lead";
  if (pathname === "/settings/access/users") return "User access exceptions";
  if (pathname === "/settings/access") return "Role permissions";
  if (pathname.startsWith("/reports/")) return "Report details";
  if (pathname.startsWith("/leads/")) return "Lead details";
  const segment = pathname.split("/").filter(Boolean).pop() ?? "";
  return segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
