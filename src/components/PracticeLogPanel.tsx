"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { practiceLogPageBlurb } from "@/lib/config-ux";
import { practiceReplayHref } from "@/lib/practice-ux";

interface ErrorTag {
  id: string;
  label: string;
}

interface RecentAttempt {
  id: string;
  verb: string;
  tense: string;
  frame: string;
  clause_form: string;
  user_line1: string;
  user_line2: string;
  is_correct: boolean;
  canonical_correction: string;
  error_tags: ErrorTag[];
  created_at: string;
}

export function PracticeLogPanel() {
  const [attempts, setAttempts] = useState<RecentAttempt[] | null>(null);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then((payload: { recent_attempts?: RecentAttempt[] }) => {
        setAttempts(payload.recent_attempts ?? []);
      })
      .catch(() => setAttempts([]));
  }, []);

  if (!attempts) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading practice log...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
          Practice Log
        </h1>
        <p className="text-sm text-zinc-400 mt-0.5">{practiceLogPageBlurb()}</p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden" data-practice-log>
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-800 flex items-center gap-1.5">
          <h2 className="text-base font-semibold text-white">Recent drills</h2>
          <InfoTooltip text="Each row is a graded exercise: what you wrote, the expected answer, and a plain-language note for anything that went wrong." />
        </div>

        {attempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No exercises graded yet. Complete an exercise in Practice to start a log.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900">
            {attempts.map((att) => (
              <div key={att.id} className="px-5 sm:px-6 py-4 bg-black space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {att.is_correct ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
                    )}
                    <span className="font-semibold text-sm text-white">{att.verb}</span>
                    <span className="text-xs text-zinc-400">
                      {att.tense} • {att.frame} • {att.clause_form}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-zinc-500">
                      {new Date(att.created_at).toLocaleString()}
                    </span>
                    <Link
                      href={practiceReplayHref(att.id)}
                      data-redo-exercise={att.id}
                      aria-label="Redo this exercise"
                      title="Redo this exercise"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Link>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-zinc-950 p-3 border border-zinc-800">
                    <span className="font-mono text-zinc-500 uppercase mr-1.5">Yours:</span>
                    <span className="text-zinc-200">
                      {att.user_line1 || "—"} → {att.user_line2 || "—"}
                    </span>
                  </div>
                  <div className="rounded-lg bg-zinc-950 p-3 border border-zinc-800">
                    <span className="font-mono text-zinc-500 uppercase mr-1.5">Expected:</span>
                    <span className="text-white">{att.canonical_correction}</span>
                  </div>
                </div>

                {(att.error_tags ?? []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-rose-400">What went wrong:</span>
                    {(att.error_tags ?? []).map((tag) => (
                      <span
                        key={tag.id}
                        data-error-tag={tag.id}
                        className="px-2 py-0.5 rounded bg-rose-950/40 text-rose-300 border border-rose-500/40 text-[11px]"
                      >
                        {tag.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
