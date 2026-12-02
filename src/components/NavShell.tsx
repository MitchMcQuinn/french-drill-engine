"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Layers,
  Menu,
  ScrollText,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

const MENU_ITEMS = [
  { href: "/", label: "Practice", hint: "Drills", icon: Terminal },
  { href: "/practice-log", label: "Practice Log", hint: "Recent drills", icon: ScrollText },
  { href: "/config", label: "Grammar", hint: "What to drill", icon: Layers },
  { href: "/guardrails", label: "Guardrails", hint: "How practice adapts", icon: SlidersHorizontal },
  { href: "/lexicon", label: "Lexicon", hint: "Words", icon: BookOpen },
  { href: "/dashboard", label: "Analytics", hint: "Progress", icon: Activity },
] as const;

export function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="min-h-screen flex flex-col bg-black text-white">
      <header className="sticky top-0 z-50 border-b border-zinc-800 bg-black/95 backdrop-blur">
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
              <span
                data-app-wordmark
                className="font-wordmark text-[1.45rem] sm:text-[1.7rem] leading-none text-white group-hover:text-zinc-200 transition-colors"
              >
                {APP_NAME}
              </span>
              <span className="text-[11px] text-zinc-500 hidden sm:block leading-none">
                {APP_TAGLINE}
              </span>
            </Link>
          </div>

          {menuOpen && (
            <nav
              id={menuId}
              data-app-menu
              aria-label="App"
              className="absolute left-4 sm:left-6 top-[calc(100%-0.35rem)] z-50 w-64 rounded-xl border border-zinc-800 bg-zinc-950 p-1.5 shadow-2xl"
            >
              {MENU_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors ${
                      active
                        ? "bg-white text-black"
                        : "text-zinc-300 hover:text-white hover:bg-zinc-900"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-sm font-medium">{item.label}</span>
                    <span className={`text-[11px] ${active ? "text-zinc-600" : "text-zinc-500"}`}>
                      {item.hint}
                    </span>
                  </Link>
                );
              })}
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

      <main className="relative z-0 flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
