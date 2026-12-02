"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Flame,
  Loader2,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { AnalyticsProgressCharts } from "@/components/AnalyticsProgressCharts";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  adaptationSliderTitle,
  adaptationValueLabel,
  ceilingSliderTitle,
  ceilingValueLabel,
  floorSliderTitle,
  floorValueLabel,
} from "@/lib/config-ux";
import type { AnalyticsProgress, CoachSummary } from "@/lib/analytics-insights";

interface WeightPoint {
  dynamic_weight: number;
  error_rate: number;
  event_type: string;
  created_at: string;
}

interface BottleneckItem {
  node_id: string;
  category: string;
  lemma: string;
  dynamic_weight: number;
  static_weight: number;
  attempts: number;
  errors: number;
  error_rate: number;
  last_seen: string | null;
  history: WeightPoint[];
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
  feedback_summary: string;
  error_nodes: string[];
  mastered_nodes: string[];
  mode_used: string;
  created_at: string;
}

interface AnalyticsPayload {
  config: {
    mode: "static" | "dynamic";
    dynamic_floor_pct: number;
    dynamic_ceiling_pct: number;
    decay_alpha: number;
  };
  totals: {
    attempts: number;
    correct: number;
    accuracy_pct: number;
    tracked_nodes: number;
    total_nodes: number;
  };
  bottlenecks: BottleneckItem[];
  mechanics: BottleneckItem[];
  recent_attempts: RecentAttempt[];
  progress: AnalyticsProgress;
  ai_summary: CoachSummary;
  ai_summary_source: "heuristic" | "gemini";
}

export function BottleneckDashboard() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [coach, setCoach] = useState<CoachSummary | null>(null);
  const [coachSource, setCoachSource] = useState<"heuristic" | "gemini">("heuristic");

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then((payload) => {
        const next = payload as AnalyticsPayload;
        setData(next);
        setCoach(next.ai_summary);
        setCoachSource(next.ai_summary_source ?? "heuristic");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    fetch("/api/analytics/coach")
      .then((res) => res.json())
      .then((payload: { ai_summary?: CoachSummary; ai_summary_source?: "heuristic" | "gemini" }) => {
        if (cancelled || !payload?.ai_summary) return;
        setCoach(payload.ai_summary);
        if (payload.ai_summary_source) setCoachSource(payload.ai_summary_source);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [data]);

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading analytics...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
          Bottleneck Analytics
        </h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          Tracks active grammatical blind spots, adaptive priority spikes, and error-rate decay over time.
        </p>
      </div>

      {coach && (
        <section
          aria-label="AI snapshot of current practice"
          className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-zinc-400">
              <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
              <span>AI snapshot</span>
              <InfoTooltip text="A short reading of your current state from graded history and bottleneck weights. Gemini rewrites it when configured; otherwise the same stats are summarized locally." />
            </div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-600">
              {coachSource === "gemini" ? "Gemini" : "Local"}
            </span>
          </div>
          <h2 className="text-lg font-semibold text-white leading-snug">{coach.headline}</h2>
          <p className="text-sm text-zinc-300 leading-relaxed">{coach.body}</p>
          {coach.focus && (
            <div className="text-xs font-mono text-zinc-400">
              Focus: <span className="text-white">{coach.focus}</span>
            </div>
          )}
        </section>
      )}

      {/* KPI Strip */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
          <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-zinc-400">
            <span className="inline-flex items-center gap-1">
              Completed
              <InfoTooltip text="Total number of graded exercises recorded in your persistent SQLite history." />
            </span>
            <Activity className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="text-3xl font-semibold font-mono text-white mt-2">
            {data.totals.attempts}
          </div>
          <div className="text-xs text-zinc-500 mt-1">
            {data.totals.correct} passed cleanly
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
          <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-zinc-400">
            <span className="inline-flex items-center gap-1">
              Accuracy
              <InfoTooltip text="Percentage of graded exercises where both Line 1 conjugation and Line 2 pronoun transformation passed." />
            </span>
            <Target className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="text-3xl font-semibold font-mono text-white mt-2">
            {data.totals.accuracy_pct}%
          </div>
          <div className="text-xs text-zinc-500 mt-1">All graded attempts</div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
          <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-zinc-400">
            <span className="inline-flex items-center gap-1">
              Tracked Nodes
              <InfoTooltip text="Count of grammar rules, tenses, verbs, and nouns you have encountered at least once so far." />
            </span>
            <TrendingUp className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="text-3xl font-semibold font-mono text-white mt-2">
            {data.totals.tracked_nodes}
            <span className="text-base font-normal text-zinc-600">
              {" "}
              / {data.totals.total_nodes}
            </span>
          </div>
          <div className="text-xs text-zinc-500 mt-1">Active graph coverage</div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
          <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-zinc-400">
            <span className="inline-flex items-center gap-1">
              Guardrails
              <InfoTooltip text="Each topic stays between a minimum review share and a maximum focus share. Speed is how fast that mix moves after each answer." />
            </span>
            <Flame className="h-4 w-4 text-zinc-500" />
          </div>
          <div className="text-sm text-white mt-2 space-y-1">
            <div>
              {floorSliderTitle()}: {floorValueLabel(data.config.dynamic_floor_pct)}
            </div>
            <div>
              {ceilingSliderTitle()}: {ceilingValueLabel(data.config.dynamic_ceiling_pct)}
            </div>
            <div>
              {adaptationSliderTitle()}: {adaptationValueLabel(data.config.decay_alpha)}
            </div>
          </div>
        </div>
      </div>

      <AnalyticsProgressCharts progress={data.progress} />

      {/* Mechanical Bottlenecks Grid */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-1.5">
            <span>Grammar Mechanics &amp; Priority Pressure</span>
            <InfoTooltip text="Each card shows the adaptive priority score (5–100) for a core French syntax rule. Scores above 65 glow red to indicate an active bottleneck; mini bars on the right show recent errors (red) vs mastered attempts (green)." />
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Higher priority scores surface more frequently in practice.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {data.mechanics.map((m) => {
            const hot = m.dynamic_weight >= 65;
            return (
              <div
                key={m.node_id}
                className={`rounded-lg border p-4 space-y-2.5 bg-black ${
                  hot ? "border-rose-500/50" : "border-zinc-800"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-medium text-white">{m.lemma}</div>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-mono font-semibold border ${
                      hot
                        ? "bg-rose-950/50 text-rose-300 border-rose-500/40"
                        : "bg-zinc-900 text-zinc-200 border-zinc-700"
                    }`}
                  >
                    {m.dynamic_weight}
                  </span>
                </div>

                {/* Weight bar */}
                <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      hot ? "bg-rose-500" : "bg-white"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(5, m.dynamic_weight))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                  <span>
                    {m.errors}/{m.attempts} err ({m.error_rate}%)
                  </span>
                  {m.history.length > 0 && (
                    <div className="flex items-end gap-0.5 h-4" title="Recent weight trajectory">
                      {m.history.slice(-10).map((pt, idx) => (
                        <span
                          key={idx}
                          className={`w-1.5 rounded-t ${
                            pt.event_type === "error" ? "bg-rose-500" : "bg-emerald-400"
                          }`}
                          style={{ height: `${Math.max(20, pt.dynamic_weight)}%` }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Exercise Log */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-800 flex items-center gap-1.5">
          <h2 className="text-base font-semibold text-white">Recent Practice Log</h2>
          <InfoTooltip text="Shows your last 15 graded exercises, comparing your submission against the canonical answer and listing any rules that received a weight bump." />
        </div>

        {data.recent_attempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No exercises graded yet. Complete an exercise in Practice to start tracking bottlenecks.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900">
            {data.recent_attempts.map((att) => (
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
                  <span className="text-[11px] font-mono text-zinc-500">
                    {new Date(att.created_at).toLocaleString()}
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-zinc-950 p-3 border border-zinc-800">
                    <span className="font-mono text-zinc-500 uppercase mr-1.5">Yours:</span>
                    <span className="text-zinc-200">
                      {att.user_line1 || "—"} → {att.user_line2 || "—"}
                    </span>
                  </div>
                  <div className="rounded-lg bg-zinc-950 p-3 border border-zinc-800">
                    <span className="font-mono text-zinc-500 uppercase mr-1.5">Canonical:</span>
                    <span className="text-white">{att.canonical_correction}</span>
                  </div>
                </div>

                {att.error_nodes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-mono text-rose-400 uppercase">
                      Penalized:
                    </span>
                    {att.error_nodes.map((id) => (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded bg-rose-950/40 text-rose-300 border border-rose-500/40 font-mono text-[11px]"
                      >
                        {id}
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
