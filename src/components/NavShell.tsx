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
  { href: "/", label: "Drill Loop", icon: Terminal },
  { href: "/config", label: "Config & Weights", icon: SlidersHorizontal },
  { href: "/lexicon", label: "Grammar & Lexicon", icon: BookOpen },
  { href: "/dashboard", label: "Bottlenecks", icon: Activity },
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
            model: data.llm?.model ?? "gemini-2.5-flash",
          });
        }
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs sm:text-sm shadow-sm">
                FR
              </div>
              <div className="leading-tight">
                <div className="font-semibold text-slate-900 text-sm sm:text-base">
                  French Drill Engine
                </div>
                <div className="text-[11px] text-slate-500 hidden sm:block">
                  6-Stage Dependency Roll + Gemini Intelligence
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
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? "bg-indigo-50 text-indigo-700"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              {status && (
                <>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[11px] sm:text-xs font-medium border ${
                      status.mode === "dynamic"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-slate-100 text-slate-700 border-slate-200"
                    }`}
                  >
                    {status.mode === "dynamic" ? "Dynamic" : "Static"}
                  </span>
                  <span
                    title={
                      status.geminiConfigured
                        ? `Live Google Gemini (${status.model})`
                        : "Set GEMINI_API_KEY in .env.local or Fly secrets to enable live Gemini"
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[11px] sm:text-xs font-medium border ${
                      status.geminiConfigured
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span className="hidden sm:inline">
                      {status.geminiConfigured ? "Gemini Live" : "Local Fallback"}
                    </span>
                    <span className="sm:hidden">
                      {status.geminiConfigured ? "Gemini" : "Demo"}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Mobile bottom-row navigation bar */}
          <nav className="md:hidden grid grid-cols-4 gap-1 pb-2 pt-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate max-w-full">{item.label.split(" ")[0]}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
