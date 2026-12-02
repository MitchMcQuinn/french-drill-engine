"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Menu,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { APP_MARK, APP_NAME, APP_TAGLINE } from "@/lib/brand";

interface NavStatus {
  geminiConfigured: boolean;
  model: string;
}

const MENU_ITEMS = [
  { href: "/", label: "Practice", hint: "Drills", icon: Terminal },
  { href: "/config", label: "Config", hint: "Grammar mix", icon: SlidersHorizontal },
  { href: "/lexicon", label: "Lexicon", hint: "Words", icon: BookOpen },
  { href: "/dashboard", label: "Analytics", hint: "Progress", icon: Activity },
] as const;

export function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<NavStatus | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    fetch("/api/config")
      .then((res) => res.json())
      .then((data) => {
        if (data?.config) {
          setStatus({
            geminiConfigured: Boolean(data.llm?.configured),
            model: data.llm?.model ?? "gemini-3.5-flash-lite",
          });
        }
      })
      .catch(() => {});
  }, [pathname]);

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
          <div className="h-14 sm:h-16 flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
              <div className="h-8 w-8 rounded-md bg-white text-black flex items-center justify-center font-bold text-xs tracking-wider group-hover:bg-zinc-200 transition-colors">
                {APP_MARK}
              </div>
              <div className="leading-tight">
                <div className="font-semibold text-white text-sm sm:text-base tracking-tight">
                  {APP_NAME}
                </div>
                <div className="text-[11px] text-zinc-500 hidden sm:block">{APP_TAGLINE}</div>
              </div>
            </Link>

            <div className="flex items-center gap-1.5 shrink-0">
              {status && (
                <span
                  title={
                    status.geminiConfigured
                      ? `Live Google Gemini (${status.model})`
                      : "Running local rule-based fallback. Set GEMINI_API_KEY for live Gemini."
                  }
                  className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[11px] font-mono uppercase tracking-wider border ${
                    status.geminiConfigured
                      ? "bg-zinc-900 text-emerald-300 border-emerald-500/40"
                      : "bg-zinc-950 text-zinc-400 border-zinc-800"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span className="hidden sm:inline">
                    {status.geminiConfigured ? "Gemini" : "Fallback"}
                  </span>
                  <span className="sm:hidden">{status.geminiConfigured ? "AI" : "Demo"}</span>
                </span>
              )}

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
            </div>
          </div>

          {menuOpen && (
            <>
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-x-0 bottom-0 top-14 sm:top-16 z-40 bg-black/60 cursor-pointer"
                onClick={() => setMenuOpen(false)}
              />
              <nav
                id={menuId}
                data-app-menu
                aria-label="App"
                className="absolute right-4 sm:right-6 top-[calc(100%-0.35rem)] z-50 w-64 rounded-xl border border-zinc-800 bg-zinc-950 p-1.5 shadow-2xl"
              >
                {MENU_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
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
            </>
          )}
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
