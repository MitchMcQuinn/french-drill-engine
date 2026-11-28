"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";

interface NavStatus {
  mode: "static" | "dynamic";
  geminiConfigured: boolean;
  model: string;
}

const NAV_ITEMS = [
  { href: "/", label: "Practice", icon: Terminal },
  { href: "/config", label: "Config", icon: SlidersHorizontal },
  { href: "/lexicon", label: "Lexicon", icon: BookOpen },
  { href: "/dashboard", label: "Analytics", icon: Activity },
];

export function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<NavStatus | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((res) => res.json())
      .then((data) => {
        if (data?.config) {
          setStatus({
            mode: data.config.mode,
            geminiConfigured: Boolean(data.llm?.configured),
            model: data.llm?.model ?? "gemini-3.5-flash-lite",
          });
        }
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-black text-white">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-black/95 backdrop-blur">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
              <div className="h-8 w-8 rounded-md bg-white text-black flex items-center justify-center font-bold text-xs tracking-wider group-hover:bg-zinc-200 transition-colors">
                FR
              </div>
              <div className="leading-tight">
                <div className="font-semibold text-white text-sm sm:text-base tracking-tight">
                  French Drill Engine
                </div>
                <div className="text-[11px] text-zinc-500 hidden sm:block">
                  Adaptive French Syntax &amp; Conjugation
                </div>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? "bg-white text-black"
                        : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              {status && (
                <>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[11px] font-mono uppercase tracking-wider border ${
                      status.mode === "dynamic"
                        ? "bg-zinc-900 text-amber-300 border-amber-500/40"
                        : "bg-zinc-950 text-zinc-300 border-zinc-700"
                    }`}
                  >
                    {status.mode === "dynamic" ? "Dynamic" : "Static"}
                  </span>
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
                    <span className="sm:hidden">
                      {status.geminiConfigured ? "AI" : "Demo"}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Mobile bottom-row navigation bar */}
          <nav className="md:hidden grid grid-cols-4 gap-1 pb-2.5 pt-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="truncate max-w-full">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
