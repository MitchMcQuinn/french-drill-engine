"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Flame,
  Loader2,
  Target,
  TrendingUp,
} from "lucide-react";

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
}

export function BottleneckDashboard() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then((payload) => setData(payload as AnalyticsPayload))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
        <span>Loading bottleneck telemetry...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Bottleneck Dashboard &amp; Error Decay
        </h1>
        <p className="text-sm text-slate-500">
          Monitors active grammatical blind spots, dynamic weight spikes, and error-rate decay across tracked nodes.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Drills Completed</span>
            <Activity className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2">{data.totals.attempts}</div>
          <div className="text-xs text-slate-500 mt-1">
            {data.totals.correct} passed cleanly
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Overall Accuracy</span>
            <Target className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2">
            {data.totals.accuracy_pct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Across recent graded attempts
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Tracked Graph Nodes</span>
            <TrendingUp className="h-4 w-4 text-amber-600" />
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2">
            {data.totals.tracked_nodes}
            <span className="text-base font-normal text-slate-400"> / {data.totals.total_nodes}</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Nodes with recorded attempt telemetry
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Guardrail Envelope</span>
            <Flame className="h-4 w-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">
            {data.config.dynamic_floor_pct}% – {data.config.dynamic_ceiling_pct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Mode: <span className="uppercase font-semibold">{data.config.mode}</span> • α={data.config.decay_alpha}
          </div>
        </div>
      </div>

      {/* Mechanical Bottlenecks Grid */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Syntactic Mechanics &amp; Dynamic Weight Pressure
          </h2>
          <p className="text-xs text-slate-500">
            Higher dynamic weight means targeted credit assignment has flagged this rule for elevated repetition in Dynamic Mode.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {data.mechanics.map((m) => {
            const hot = m.dynamic_weight >= 65;
            return (
              <div
                key={m.node_id}
                className={`rounded-xl border p-4 space-y-2.5 ${
                  hot ? "border-rose-200 bg-rose-50/40" : "border-slate-200 bg-slate-50/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{m.lemma}</div>
                    <div className="text-[11px] font-mono text-slate-400">{m.node_id}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
                      hot
                        ? "bg-rose-100 text-rose-800"
                        : "bg-indigo-100 text-indigo-800"
                    }`}
                  >
                    {m.dynamic_weight}
                  </span>
                </div>

                {/* Weight bar */}
                <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      hot ? "bg-rose-500" : "bg-indigo-600"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(5, m.dynamic_weight))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {m.errors} err / {m.attempts} attempts ({m.error_rate}%)
                  </span>
                  {m.history.length > 0 && (
                    <div className="flex items-end gap-0.5 h-4" title="Recent weight trajectory">
                      {m.history.slice(-10).map((pt, idx) => (
                        <span
                          key={idx}
                          className={`w-1.5 rounded-t ${
                            pt.event_type === "error" ? "bg-rose-500" : "bg-emerald-500"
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

      {/* Recent Drill Attempts */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Recent Drill Log</h2>
        </div>

        {data.recent_attempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No drills graded yet. Complete a drill on the Drill Loop tab to populate live bottleneck telemetry!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recent_attempts.map((att) => (
              <div key={att.id} className="px-6 py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {att.is_correct ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-600" />
                    )}
                    <span className="font-semibold text-sm text-slate-900">
                      {att.verb}
                    </span>
                    <span className="text-xs text-slate-500">
                      {att.tense} • {att.frame} • {att.clause_form}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {new Date(att.created_at).toLocaleString()}
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                    <span className="font-semibold text-slate-500">Your answer: </span>
                    <span className="text-slate-800">
                      {att.user_line1 || "—"} → {att.user_line2 || "—"}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                    <span className="font-semibold text-slate-500">Canonical: </span>
                    <span className="text-slate-800">{att.canonical_correction}</span>
                  </div>
                </div>

                {att.error_nodes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-rose-700 font-medium">Penalized:</span>
                    {att.error_nodes.map((id) => (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-mono text-[11px]"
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
