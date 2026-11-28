"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Dices,
  Eye,
  EyeOff,
  Loader2,
  Send,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { GeneratedDrillPayload, GradeOutput } from "@/lib/types";
import { diffFrenchWords } from "@/lib/diff";

const FRENCH_ACCENTS = ["é", "è", "ê", "ë", "ç", "à", "â", "ù", "û", "ô", "î", "ï", "œ", "’"];

interface WeightUpdate {
  node_id: string;
  lemma: string;
  before: number;
  after: number;
  outcome: "error" | "mastered";
}

interface GradeResponse {
  attempt_id: string;
  grade: GradeOutput;
  weight_updates: WeightUpdate[];
  llm_provider: "gemini" | "fallback";
}

export function DrillWorkspace() {
  const [drill, setDrill] = useState<GeneratedDrillPayload | null>(null);
  const [loadingRoll, setLoadingRoll] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [userLine1, setUserLine1] = useState("");
  const [userLine2, setUserLine2] = useState("");
  const [activeField, setActiveField] = useState<"line1" | "line2">("line1");
  const line1Ref = useRef<HTMLInputElement>(null);
  const line2Ref = useRef<HTMLInputElement>(null);

  const [result, setResult] = useState<GradeResponse | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [streak, setStreak] = useState(0);

  const rollNextDrill = useCallback(async () => {
    setLoadingRoll(true);
    setError(null);
    setResult(null);
    setUserLine1("");
    setUserLine2("");
    setShowHint(false);

    try {
      const res = await fetch("/api/drill/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate drill.");
      }
      setDrill(data as GeneratedDrillPayload);
      setTimeout(() => line1Ref.current?.focus(), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error rolling drill.");
    } finally {
      setLoadingRoll(false);
    }
  }, []);

  useEffect(() => {
    rollNextDrill();
  }, [rollNextDrill]);

  const insertAccent = (char: string) => {
    const ref = activeField === "line1" ? line1Ref.current : line2Ref.current;
    const value = activeField === "line1" ? userLine1 : userLine2;
    const setter = activeField === "line1" ? setUserLine1 : setUserLine2;

    if (!ref) {
      setter(value + char);
      return;
    }

    const start = ref.selectionStart ?? value.length;
    const end = ref.selectionEnd ?? value.length;
    const next = value.slice(0, start) + char + value.slice(end);
    setter(next);
    requestAnimationFrame(() => {
      ref.focus();
      ref.setSelectionRange(start + char.length, start + char.length);
    });
  };

  const submitAnswer = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!drill || grading) return;
    if (!userLine1.trim() && !userLine2.trim()) return;

    setGrading(true);
    setError(null);

    try {
      const res = await fetch("/api/drill/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roll: drill.roll,
          prompt: drill.prompt,
          userLine1,
          userLine2,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to grade response.");
      }
      const graded = data as GradeResponse;
      setResult(graded);
      setStreak((prev) => (graded.grade.is_correct ? prev + 1 : 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to grade answer.");
    } finally {
      setGrading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Adaptive Syntax Drill Loop
          </h1>
          <p className="text-sm text-slate-500">
            Conjugate Line 1 with the right auxiliary &amp; agreement, then pronominalize in Line 2.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {streak > 0 && (
            <div className="px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
              Streak: {streak}
            </div>
          )}
          <button
            type="button"
            onClick={rollNextDrill}
            disabled={loadingRoll}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer"
          >
            {loadingRoll ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Dices className="h-4 w-4" />
            )}
            New 6-Stage Roll
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
          <div>
            <div className="font-semibold">Engine Error</div>
            <p>{error}</p>
          </div>
        </div>
      )}

      {/* Main Drill Card */}
      {loadingRoll && !drill ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 flex flex-col items-center justify-center text-slate-500 gap-3 shadow-sm">
          <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          <p className="text-sm">Executing 6-stage dependency roll &amp; rendering prompt...</p>
        </div>
      ) : drill ? (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {/* Prompt Header Strip */}
          <div className="bg-slate-900 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs uppercase tracking-wider text-indigo-300 font-semibold">
                Target Verb &amp; Configuration
              </div>
              <div className="text-lg sm:text-xl font-bold tracking-tight">
                {drill.prompt.target_verb_display}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-md bg-white/10 text-slate-100 font-medium">
                {drill.roll.clause_form.lemma}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-white/10 text-slate-100 font-medium">
                {drill.roll.tense_mood.lemma}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-indigo-500/30 border border-indigo-400/40 text-indigo-100 font-medium">
                {drill.roll.syntactic_frame.lemma}
              </span>
              <span className="px-2 py-1 rounded-md bg-white/10 text-slate-300 inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3" />
                {drill.llm_provider === "gemini" ? "Gemini" : "Fallback"}
              </span>
            </div>
          </div>

          {/* Prompt Body */}
          <div className="p-6 space-y-6">
            <div className="grid gap-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Line 1 — Conjugation &amp; Auxiliary
                  </span>
                  <span className="text-xs font-mono text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                    ({drill.roll.verb.lemma})
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-medium text-slate-900 leading-relaxed">
                  {drill.prompt.line1_prompt}
                </p>
              </div>

              <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                    Line 2 — Pronoun / Clause Transformation
                  </div>
                  <p className="text-sm sm:text-base font-medium text-slate-800">
                    {drill.prompt.line2_instruction}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-900 px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 cursor-pointer"
                >
                  {showHint ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showHint ? "Hide Hint" : "Grammar Hint"}
                </button>
              </div>

              {showHint && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <span>{drill.prompt.context_hint}</span>
                  <span className="font-mono font-semibold">
                    Target clitics: {drill.roll.target_clitics.join(" + ") || "none"}
                  </span>
                </div>
              )}
            </div>

            {/* Dual Input Form + French Accent Quick-Keys */}
            <form onSubmit={submitAnswer} className="space-y-4">
              {/* Accent Quick-Keys */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 mr-1 font-medium">Accents:</span>
                {FRENCH_ACCENTS.map((char) => (
                  <button
                    key={char}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertAccent(char);
                    }}
                    className="h-8 min-w-8 px-2 rounded-md border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-sm font-medium text-slate-800 shadow-xs transition-colors cursor-pointer"
                  >
                    {char}
                  </button>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-1">
                <div>
                  <label
                    htmlFor="line1-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
                  >
                    Line 1 Response (Full sentence or blank completion)
                  </label>
                  <input
                    ref={line1Ref}
                    id="line1-input"
                    type="text"
                    value={userLine1}
                    onFocus={() => setActiveField("line1")}
                    onChange={(e) => setUserLine1(e.target.value)}
                    placeholder="Ex: Marie a descendu les valises."
                    disabled={grading}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="line2-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
                  >
                    Line 2 Transformation (Pronominalized / Transformed)
                  </label>
                  <input
                    ref={line2Ref}
                    id="line2-input"
                    type="text"
                    value={userLine2}
                    onFocus={() => setActiveField("line2")}
                    onChange={(e) => setUserLine2(e.target.value)}
                    placeholder="Ex: Elle les a descendues."
                    disabled={grading}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setShowInspector((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {showInspector ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                  Inspect 6-Stage Dependency Roll
                </button>

                <div className="flex items-center gap-2">
                  {result && (
                    <button
                      type="button"
                      onClick={rollNextDrill}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Next Drill
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={grading || (!userLine1.trim() && !userLine2.trim())}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 shadow-sm transition-colors cursor-pointer"
                  >
                    {grading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {grading ? "Grading..." : "Check Answer"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Instant Breakdown & Diff Panel */}
      {result && (
        <div
          className={`rounded-2xl border p-6 space-y-5 shadow-sm ${
            result.grade.is_correct
              ? "border-emerald-200 bg-emerald-50/50"
              : "border-rose-200 bg-rose-50/40"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {result.grade.is_correct ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-6 w-6 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <h2
                  className={`text-lg font-bold ${
                    result.grade.is_correct ? "text-emerald-900" : "text-rose-900"
                  }`}
                >
                  {result.grade.is_correct
                    ? "Exact / Valid French Execution"
                    : "Mechanical Bottleneck Detected"}
                </h2>
                <p className="text-sm text-slate-700 mt-1">{result.grade.feedback_summary}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-medium">
              <span
                className={`px-2.5 py-1 rounded-full border ${
                  result.grade.line1_correct
                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                    : "bg-rose-100 text-rose-800 border-rose-200"
                }`}
              >
                Line 1: {result.grade.line1_correct ? "Pass" : "Needs Fix"}
              </span>
              <span
                className={`px-2.5 py-1 rounded-full border ${
                  result.grade.line2_correct
                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                    : "bg-rose-100 text-rose-800 border-rose-200"
                }`}
              >
                Line 2: {result.grade.line2_correct ? "Pass" : "Needs Fix"}
              </span>
            </div>
          </div>

          {/* Diff Comparison */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Line 1 Diff vs Canonical
              </div>
              <div className="flex flex-wrap gap-1.5 text-sm leading-relaxed">
                {diffFrenchWords(userLine1, result.grade.canonical_line1).map((tok, idx) => (
                  <span
                    key={idx}
                    className={
                      tok.status === "equal"
                        ? "text-slate-800"
                        : tok.status === "removed"
                        ? "line-through bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded"
                        : "bg-emerald-100 text-emerald-900 font-semibold px-1.5 py-0.5 rounded"
                    }
                  >
                    {tok.text}
                  </span>
                ))}
              </div>
              <div className="text-xs text-slate-500 pt-1 border-t border-slate-100">
                Canonical: <span className="font-medium text-slate-800">{result.grade.canonical_line1}</span>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Line 2 Diff vs Canonical
              </div>
              <div className="flex flex-wrap gap-1.5 text-sm leading-relaxed">
                {diffFrenchWords(userLine2, result.grade.canonical_line2).map((tok, idx) => (
                  <span
                    key={idx}
                    className={
                      tok.status === "equal"
                        ? "text-slate-800"
                        : tok.status === "removed"
                        ? "line-through bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded"
                        : "bg-emerald-100 text-emerald-900 font-semibold px-1.5 py-0.5 rounded"
                    }
                  >
                    {tok.text}
                  </span>
                ))}
              </div>
              <div className="text-xs text-slate-500 pt-1 border-t border-slate-100">
                Canonical: <span className="font-medium text-slate-800">{result.grade.canonical_line2}</span>
              </div>
            </div>
          </div>

          {/* Targeted Credit Assignment Breakdown */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Targeted Credit Assignment (Dynamic Weight Updates)
            </div>
            <div className="flex flex-wrap gap-2">
              {result.weight_updates.map((u) => (
                <span
                  key={u.node_id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                    u.outcome === "error"
                      ? "bg-rose-50 text-rose-800 border-rose-200"
                      : "bg-emerald-50 text-emerald-800 border-emerald-200"
                  }`}
                >
                  <span className="font-mono">{u.node_id}</span>
                  <span className="text-[11px] opacity-80">
                    {u.before} → {u.after}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible 6-Stage Dependency Roll Inspector */}
      {drill && showInspector && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                6-Stage Weighted Dependency Pipeline Audit
              </h3>
              <p className="text-xs text-slate-500">
                Roll ID: <span className="font-mono">{drill.roll.roll_id}</span> • Mode:{" "}
                <span className="font-semibold uppercase">{drill.roll.mode_used}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {drill.roll.active_mechanics.map((m) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[11px]"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
            {drill.roll.stage_audits.map((stage) => (
              <div
                key={stage.stage}
                className="px-4 py-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px]">
                      Roll {stage.stage}
                    </span>
                    <span className="font-semibold text-slate-800">{stage.name}</span>
                    <span className="text-indigo-700 font-medium">→ {stage.selected_label}</span>
                  </div>
                  {stage.pruned_reasons.length > 0 && (
                    <div className="text-slate-500 pl-14">
                      Pruning: {stage.pruned_reasons.join(" • ")}
                    </div>
                  )}
                </div>

                <div className="text-slate-500 font-mono shrink-0 sm:text-right">
                  pool: {stage.candidate_count} • p={stage.effective_probability}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
