"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Ban,
  BookPlus,
  Flag,
  GraduationCap,
  Layers,
  Library,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import { APP_TAGLINE } from "@/lib/brand";
import type { AppRole } from "@/lib/access";
import { roleAtLeast } from "@/lib/access";
import { AppWordmark } from "@/components/AppWordmark";
import { useViewTransitionClicks, ViewStage } from "@/components/ViewStage";
import { VIEW_NAVIGATION_START_EVENT } from "@/lib/view-ux";

const MENU_ITEMS = [
  { href: "/", label: "Practice", hint: "Drills", icon: Terminal, minRole: "user", group: "main" },
  { href: "/practice-log", label: "Practice Log", hint: "Recent drills", icon: ScrollText, minRole: "user", group: "main" },
  { href: "/dashboard", label: "Analytics", hint: "Progress", icon: Activity, minRole: "user", group: "main" },
  { href: "/config", label: "Grammar", hint: "What to drill", icon: Layers, minRole: "user", group: "main" },
  { href: "/guardrails", label: "Guardrails", hint: "How practice adapts", icon: SlidersHorizontal, minRole: "user", group: "main" },
  { href: "/lexicon", label: "Lexicon", hint: "Words", icon: BookOpen, minRole: "user", group: "main" },
  { href: "/catalog", label: "Catalog", hint: "Saved drills", icon: Library, minRole: "admin", group: "admin" },
  { href: "/rerolls", label: "Rerolls", hint: "Gate denials", icon: RefreshCw, minRole: "admin", group: "admin" },
  { href: "/admin", label: "Access", hint: "Allow list", icon: Shield, minRole: "admin", group: "admin" },
  { href: "/vocabulary", label: "Add Vocabulary", hint: "Custom words", icon: BookPlus, minRole: "super_admin", group: "super_admin" },
  { href: "/levels", label: "Levels", hint: "Preset configs", icon: GraduationCap, minRole: "super_admin", group: "super_admin" },
  { href: "/reports", label: "Reports", hint: "Drill issues", icon: Flag, minRole: "super_admin", group: "super_admin" },
  { href: "/bans", label: "Combination bans", hint: "Grammar & lexicon", icon: Ban, minRole: "super_admin", group: "super_admin" },
] as const;

type MenuItem = (typeof MENU_ITEMS)[number];

function MenuLink({
  item,
  pathname,
}: {
  item: MenuItem;
  pathname: string;
}) {
  const Icon = item.icon;
  const active = pathname === item.href;
  return (
    <Link
      href={item.href}
      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors ${
        active ? "bg-white text-black" : "text-zinc-300 hover:text-white hover:bg-zinc-900"
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 text-sm font-medium">{item.label}</span>
      <span className={`text-[11px] ${active ? "text-zinc-600" : "text-zinc-500"}`}>{item.hint}</span>
    </Link>
  );
}

interface AuthMe {
  signedIn: boolean;
  allowed: boolean;
  googleConfigured: boolean;
  email?: string;
  role?: AppRole | null;
  levelId?: string | null;
  levelLocked?: boolean;
  menu?: string[];
}

export function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  useViewTransitionClicks();
  const [menuOpen, setMenuOpen] = useState(false);
  const [auth, setAuth] = useState<AuthMe | null>(null);
  const menuId = useId();

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data: AuthMe) => setAuth(data))
      .catch(() => setAuth({ signedIn: false, allowed: false, googleConfigured: false }));
  }, []);

  useEffect(() => {
    if (!auth?.googleConfigured) return;
    if (pathname === "/signin" || pathname === "/pending") return;
    if (!auth.signedIn) {
      window.location.replace("/signin");
      return;
    }
    if (!auth.allowed) {
      window.location.replace("/pending");
    }
  }, [auth, pathname]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // Close the menu after VT has snapshotted A — never in the same click as the
  // navigation start, or A re-renders mid-transition (fade out → fade back in).
  useEffect(() => {
    const onNavStart = () => setMenuOpen(false);
    document.addEventListener(VIEW_NAVIGATION_START_EVENT, onNavStart);
    return () => document.removeEventListener(VIEW_NAVIGATION_START_EVENT, onNavStart);
  }, []);

  const hideChrome = pathname === "/signin" || pathname === "/pending";

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (hideChrome) {
    return (
      <div className="min-h-screen flex flex-col bg-black text-white">
        <main className="relative z-0 flex-1">
          <ViewStage pathname={pathname}>{children}</ViewStage>
        </main>
      </div>
    );
  }

  const visibleMenu = MENU_ITEMS.filter((item) => {
    if (!auth?.allowed || !auth.role) return item.minRole === "user";
    if (auth.levelLocked && (item.href === "/config" || item.href === "/lexicon")) {
      return false;
    }
    return roleAtLeast(auth.role, item.minRole);
  });
  const mainItems = visibleMenu.filter((item) => item.group === "main");
  const adminItems = visibleMenu.filter((item) => item.group === "admin");
  const superAdminItems = visibleMenu.filter((item) => item.group === "super_admin");

  return (
    <div className="min-h-screen flex flex-col bg-black text-white">
      <header
        data-app-chrome
        className="sticky top-0 z-50 border-b border-zinc-800 bg-black/95 backdrop-blur"
      >
        <div className="relative mx-auto max-w-5xl px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-start gap-2 sm:gap-3">
            <button
              type="button"
              data-app-menu-toggle
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              onClick={() => setMenuOpen((open) => !open)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link href="/" className="flex flex-col justify-center gap-0.5 shrink-0 group">
              <AppWordmark className="text-[1.45rem] sm:text-[1.7rem]" />
              <span className="text-[11px] text-zinc-500 hidden sm:block leading-none whitespace-nowrap">
                {APP_TAGLINE}
              </span>
            </Link>
            <div data-app-header-end className="ml-auto flex items-center" />
          </div>

          {menuOpen && (
            <nav
              id={menuId}
              data-app-menu
              aria-label="App"
              className="absolute left-4 sm:left-6 top-[calc(100%-0.35rem)] z-50 w-72 rounded-xl border border-zinc-800 bg-zinc-950 p-1.5 shadow-2xl"
            >
              {mainItems.map((item) => (
                <MenuLink key={item.href} item={item} pathname={pathname} />
              ))}
              {adminItems.length > 0 ? (
                <div data-app-menu-admin className="mt-1.5 border-t border-zinc-800 pt-1.5">
                  <p className="px-3 pb-1 pt-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Admin
                  </p>
                  {adminItems.map((item) => (
                    <MenuLink key={item.href} item={item} pathname={pathname} />
                  ))}
                </div>
              ) : null}
              {superAdminItems.length > 0 ? (
                <div data-app-menu-super-admin className="mt-1.5 border-t border-zinc-800 pt-1.5">
                  <p className="px-3 pb-1 pt-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Super admin
                  </p>
                  {superAdminItems.map((item) => (
                    <MenuLink key={item.href} item={item} pathname={pathname} />
                  ))}
                </div>
              ) : null}
              {auth?.googleConfigured && !auth.signedIn ? (
                <a
                  href="/signin"
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-zinc-300 hover:text-white hover:bg-zinc-900"
                >
                  <LogIn className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-sm font-medium">Sign in</span>
                </a>
              ) : null}
              {auth?.signedIn && auth.googleConfigured ? (
                <a
                  href="/api/auth/logout"
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-zinc-300 hover:text-white hover:bg-zinc-900"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-sm font-medium">Sign out</span>
                </a>
              ) : null}
            </nav>
          )}
        </div>
      </header>

      {menuOpen && (
        <button
          type="button"
          data-app-menu-overlay
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-black/60 cursor-pointer"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <main className="relative z-0 flex-1 mx-auto w-full min-w-0 max-w-5xl px-4 sm:px-6 py-6 sm:py-8">
        <ViewStage pathname={pathname}>{children}</ViewStage>
      </main>
    </div>
  );
}
