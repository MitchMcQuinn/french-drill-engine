"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PageLoading } from "@/components/LoadingArrows";
import { roleAtLeast, type AppRole } from "@/lib/access";
import type { GateRerollRecord, GenerationOutcomeRecord } from "@/db/repository";
import type { RerollHealthPoint } from "@/lib/reroll-catalog-ux";
import { runRerollBatchClientSteps } from "@/lib/reroll-batch-client";
import {
  rerollBatchProgressLabel,
  rerollBatchProgressPercent,
  summarizeRerollBatchNote,
} from "@/lib/reroll-batch-progress";
import {
  EMPTY_REROLL_FACETS,
  EMPTY_REROLL_FILTERS,
  buildRerollHealthTimeline,
  filterRerollCatalogItems,
  parseRerollHealthRecentLimit,
  readStoredRerollHealthRecentLimitRaw,
  rerollBanChipLabel,
  rerollCatalogFacets,
  rerollCatalogPageBlurb,
  rerollHealthSummary,
  rerollOutcomeLabel,
  selectRecentGenerationOutcomes,
  writeStoredRerollHealthRecentLimitRaw,
  type RerollCatalogFacets,
  type RerollCatalogFilters,
} from "@/lib/reroll-catalog-ux";

const SELECT_CLASS =
  "w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white";

const HEALTH_RECENT_INPUT_CLASS =
  "w-24 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-sm text-white tabular-nums";

type AdaptiveRule = {
  rule_key: string;
  kind: "block_locative_pair" | "block_direct_object_pair";
  frame_code: string;
  verb: string;
  noun: string;
  hit_count: number;
  trigger_reason: string;
  explanation: string;
};

function RerollHealthChart({ points }: { points: RerollHealthPoint[] }) {
  const width = 720;
  const height = 180;
  const pad = { top: 16, right: 12, bottom: 26, left: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const safe =
    points.length > 0
      ? points
      : [
          {
            bucket_start: new Date().toISOString(),
            total: 0,
            reroll_required: 0,
            first_pass: 0,
            fallback_or_cap: 0,
            error_rate_pct: 0,
          },
        ];
  const maxY = Math.max(5, ...safe.map((p) => p.error_rate_pct), 100);
  const xOf = (idx: number) =>
    pad.left + (safe.length <= 1 ? innerW / 2 : (idx / (safe.length - 1)) * innerW);
  const yOf = (v: number) => pad.top + innerH - (v / maxY) * innerH;
  const pts = safe.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.error_rate_pct).toFixed(1)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-[180px]"
      role="img"
      aria-label="Reroll error rate over sequence"
    >
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = yOf(tick);
        return (
          <g key={tick}>
            <line x1={pad.left} x2={pad.left + innerW} y1={y} y2={y} stroke="#27272a" strokeWidth="1" />
            <text x={pad.left - 6} y={y + 3} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="ui-monospace, monospace">
              {tick}%
            </text>
          </g>
        );
      })}
      <polyline fill="none" stroke="#facc15" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={pts} />
      {safe.map((p, i) => (
        <circle key={p.bucket_start} cx={xOf(i)} cy={yOf(p.error_rate_pct)} r="3.5" fill="#09090b" stroke="#facc15" />
      ))}
      <text x={pad.left} y={height - 8} textAnchor="start" fill="#71717a" fontSize="10" fontFamily="ui-monospace, monospace">
        1
      </text>
      <text x={pad.left + innerW} y={height - 8} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="ui-monospace, monospace">
        {safe.length}
      </text>
    </svg>
  );
}

export function RerollCatalogPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [allItems, setAllItems] = useState<GateRerollRecord[] | null>(null);
  const [facets, setFacets] = useState<RerollCatalogFacets>(EMPTY_REROLL_FACETS);
  const [filters, setFilters] = useState<RerollCatalogFilters>(EMPTY_REROLL_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    completed: number;
    requested: number;
    catalog_hits: number;
  } | null>(null);
  const [batchNote, setBatchNote] = useState<string | null>(null);
  const [generationOutcomes, setGenerationOutcomes] = useState<GenerationOutcomeRecord[]>([]);
  const [healthRecentRaw, setHealthRecentRaw] = useState("");
  const [adaptiveRules, setAdaptiveRules] = useState<AdaptiveRule[]>([]);
  const [adaptiveBusyRuleKey, setAdaptiveBusyRuleKey] = useState<string | null>(null);
  const [adaptiveBulkBusy, setAdaptiveBulkBusy] = useState(false);

  useEffect(() => {
    setHealthRecentRaw(readStoredRerollHealthRecentLimitRaw());
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: AppRole | null }) => {
        if (me.role && roleAtLeast(me.role, "admin")) {
          setAllowed(true);
          return;
        }
        window.location.replace("/");
      })
      .catch(() => window.location.replace("/"));
  }, []);

  const reloadCatalog = useCallback((opts?: { soft?: boolean }) => {
    return fetch("/api/rerolls")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load the reroll catalog.");
        setAllItems(data.items ?? []);
        setFacets(data.facets ?? rerollCatalogFacets(data.items ?? []));
        setGenerationOutcomes(data.generation_outcomes ?? []);
        setAdaptiveRules(data.adaptive_rules ?? []);
      })
      .catch((err: Error) => {
        if (opts?.soft) {
          console.error("[rerolls] soft catalog refresh failed:", err.message);
          return;
        }
        setError(err.message);
        setAllItems([]);
        setFacets(EMPTY_REROLL_FACETS);
        setGenerationOutcomes([]);
        setAdaptiveRules([]);
      });
  }, []);

  useEffect(() => {
    if (!allowed) return;
    void reloadCatalog();
  }, [allowed, reloadCatalog]);

  const items = useMemo(
    () => (allItems ? filterRerollCatalogItems(allItems, filters) : null),
    [allItems, filters]
  );

  const healthRecentLimit = parseRerollHealthRecentLimit(healthRecentRaw);
  const healthRows = useMemo(
    () => selectRecentGenerationOutcomes(generationOutcomes, healthRecentLimit),
    [generationOutcomes, healthRecentLimit]
  );
  const generationSummary = useMemo(() => rerollHealthSummary(healthRows), [healthRows]);
  const generationTimeline = useMemo(
    () => buildRerollHealthTimeline(healthRows),
    [healthRows]
  );

  function patchFilters(patch: Partial<RerollCatalogFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setOpenId(null);
  }

  async function runBatchGenerate(count: number) {
    setBatchRunning(true);
    setBatchProgress({ completed: 0, requested: count, catalog_hits: 0 });
    setBatchNote(null);
    setError(null);
    try {
      // One short request per exercise: keeps Fly proxies from killing a
      // long-lived stream, and lets Generation health / denials refresh live.
      const done = await runRerollBatchClientSteps({
        count,
        onProgress: (progress) => {
          setBatchProgress({
            completed: progress.attempted,
            requested: progress.requested,
            catalog_hits: progress.catalog_hits,
          });
        },
        onStepComplete: async () => {
          await reloadCatalog({ soft: true });
        },
      });

      if (done.completed === 0 && done.errors.length > 0) {
        throw new Error(done.errors[0] || "Batch generate failed.");
      }

      setBatchNote(
        summarizeRerollBatchNote({
          completed: done.completed,
          requested: done.requested,
          denialsLogged: done.denials_logged,
          catalogHits: done.catalog_hits,
          denyReasons: done.deny_reasons,
          errors: done.errors,
        })
      );
      await reloadCatalog({ soft: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch generate failed.");
      await reloadCatalog({ soft: true });
    } finally {
      setBatchRunning(false);
      setBatchProgress(null);
    }
  }

  async function disableAdaptiveRule(ruleKey: string) {
    setAdaptiveBusyRuleKey(ruleKey);
    setError(null);
    try {
      const res = await fetch("/api/rerolls/adaptive-rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule_key: ruleKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not disable adaptive rule.");
      setAdaptiveRules(data.adaptive_rules ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable adaptive rule.");
    } finally {
      setAdaptiveBusyRuleKey(null);
    }
  }

  async function clearActiveAdaptiveRules() {
    setAdaptiveBulkBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rerolls/adaptive-rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clear_active: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not clear adaptive rules.");
      setAdaptiveRules(data.adaptive_rules ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear adaptive rules.");
    } finally {
      setAdaptiveBulkBusy(false);
    }
  }

  return (
    <PageLoading loading={allowed !== true || !items} label="Loading reroll catalog">
      {allowed === true && items ? (
        <div className="space-y-6" data-reroll-catalog>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
                Reroll catalog
              </h1>
              <p className="text-sm text-zinc-400 mt-0.5">{rerollCatalogPageBlurb()}</p>
            </div>
            <button
              type="button"
              data-reroll-batch-generate
              disabled={batchRunning}
              onClick={() => void runBatchGenerate(100)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white hover:border-zinc-400 disabled:opacity-60 cursor-pointer shrink-0"
            >
              {batchRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {batchRunning
                ? batchProgress
                  ? `Generating ${rerollBatchProgressLabel(batchProgress.completed, batchProgress.requested)}…`
                  : "Generating…"
                : "Generate 100 exercises"}
            </button>
          </div>

          {batchRunning && batchProgress ? (
            <div
              className="rounded-lg border border-zinc-700 bg-zinc-900/60 px-4 py-3"
              data-reroll-batch-progress
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={batchProgress.requested}
              aria-valuenow={batchProgress.completed}
              aria-label="Batch exercise generation progress"
            >
              <div className="mb-2 flex items-center justify-between gap-3 text-sm text-zinc-300">
                <span>Generating exercises</span>
                <span className="tabular-nums text-zinc-400">
                  {rerollBatchProgressLabel(
                    batchProgress.completed,
                    batchProgress.requested
                  )}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-sky-500 transition-[width] duration-300 ease-out"
                  style={{
                    width: `${rerollBatchProgressPercent(
                      batchProgress.completed,
                      batchProgress.requested
                    )}%`,
                  }}
                />
              </div>
              <div
                className="mt-2 text-xs tabular-nums text-zinc-500"
                data-reroll-batch-catalog-hits
              >
                Already in catalog: {batchProgress.catalog_hits}
              </div>
            </div>
          ) : null}

          {batchNote ? (
            <div className="rounded-lg border border-zinc-700 bg-zinc-900/60 px-4 py-3 text-sm text-zinc-300">
              {batchNote}
            </div>
          ) : null}

          {error ? (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          ) : null}

          {generationOutcomes.length > 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden" data-reroll-health>
              <div className="px-5 sm:px-6 py-4 border-b border-zinc-800">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-base font-semibold text-white">Generation health</h2>
                    <InfoTooltip text="Tracks whether a drill was approved on the first pass or needed one or more rerolls before a usable exercise was returned. Enter a number to limit metrics to that many most recent generations; leave blank for all time." />
                  </div>
                  <label
                    className="flex items-center gap-2 text-xs text-zinc-400"
                    data-reroll-health-recent
                  >
                    <span className="whitespace-nowrap">Latest</span>
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      placeholder="All"
                      value={healthRecentRaw}
                      onChange={(e) => {
                        const next = e.target.value;
                        setHealthRecentRaw(next);
                        writeStoredRerollHealthRecentLimitRaw(next);
                      }}
                      className={HEALTH_RECENT_INPUT_CLASS}
                      aria-label="Limit generation health to the most recent N rolls"
                    />
                    <span className="whitespace-nowrap text-zinc-500">
                      {healthRecentLimit == null
                        ? `of ${generationOutcomes.length} all-time`
                        : `of ${generationOutcomes.length} · showing ${generationSummary.total}`}
                    </span>
                  </label>
                </div>
              </div>
              <div className="px-5 sm:px-6 py-4 space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-zinc-800 bg-black/40 px-4 py-3"><div className="text-[11px] uppercase tracking-wide text-zinc-500">Generations</div><div className="mt-1 text-xl font-semibold text-white">{generationSummary.total}</div></div>
                  <div className="rounded-lg border border-zinc-800 bg-black/40 px-4 py-3"><div className="text-[11px] uppercase tracking-wide text-zinc-500">First pass</div><div className="mt-1 text-xl font-semibold text-emerald-300">{generationSummary.first_pass}</div></div>
                  <div className="rounded-lg border border-zinc-800 bg-black/40 px-4 py-3"><div className="text-[11px] uppercase tracking-wide text-zinc-500">Needed reroll</div><div className="mt-1 text-xl font-semibold text-amber-300">{generationSummary.reroll_required}</div></div>
                  <div className="rounded-lg border border-zinc-800 bg-black/40 px-4 py-3"><div className="text-[11px] uppercase tracking-wide text-zinc-500">Error rate</div><div className="mt-1 text-xl font-semibold text-white">{generationSummary.error_rate_pct}%</div></div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
                    <span>Reroll-required rate by sequence</span>
                    <span>{generationTimeline.length} point{generationTimeline.length === 1 ? "" : "s"}</span>
                  </div>
                  <RerollHealthChart points={generationTimeline} />
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden" data-adaptive-rules>
            <div className="px-5 sm:px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-semibold text-white">Adaptive constraints</h2>
                <InfoTooltip text="A guarded auto-tightening layer. When the same safe-to-classify reroll pattern repeats, Encore can temporarily block that exact verb × noun × frame pair before generation." />
                <div className="ml-auto">
                  <button
                    type="button"
                    disabled={adaptiveRules.length === 0 || adaptiveBulkBusy}
                    onClick={() => void clearActiveAdaptiveRules()}
                    className="inline-flex items-center justify-center rounded-lg border border-zinc-700 bg-black px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 disabled:opacity-50 cursor-pointer"
                  >
                    {adaptiveBulkBusy ? "Clearing…" : "Clear active"}
                  </button>
                </div>
              </div>
            </div>
            <div className="px-5 sm:px-6 py-4">
              {adaptiveRules.length === 0 ? (
                <p className="text-sm text-zinc-400">
                  No adaptive exact-pair blocks are active yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {adaptiveRules.map((rule) => (
                    <div
                      key={rule.rule_key}
                      className="rounded-lg border border-zinc-800 bg-black/40 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          {rule.verb} × {rule.noun}
                        </span>
                        <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[11px] uppercase tracking-wide text-zinc-300">
                          {rule.kind === "block_locative_pair" ? "Locative pair block" : "Direct-object pair block"}
                        </span>
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                          {rule.hit_count} reroll hit{rule.hit_count === 1 ? "" : "s"}
                        </span>
                        <button
                          type="button"
                          disabled={adaptiveBusyRuleKey === rule.rule_key}
                          onClick={() => void disableAdaptiveRule(rule.rule_key)}
                          className="ml-auto inline-flex items-center justify-center rounded-lg border border-zinc-700 bg-black px-2.5 py-1 text-[11px] text-zinc-200 hover:border-zinc-500 disabled:opacity-50 cursor-pointer"
                        >
                          {adaptiveBusyRuleKey === rule.rule_key ? "Disabling…" : "Disable"}
                        </button>
                      </div>
                      <p className="mt-2 text-sm text-zinc-300">{rule.explanation}</p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Last trigger: {rule.trigger_reason}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-zinc-800 space-y-3">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-semibold text-white">Gate denials</h2>
                <InfoTooltip text="Each row is a denied draft that the quality gate rejected, with the judge reason that caused the regenerate." />
                <span className="ml-auto text-xs font-mono text-zinc-500">
                  {items.length !== (allItems?.length ?? 0)
                    ? `${items.length} of ${allItems?.length} denials`
                    : `${items.length} ${items.length === 1 ? "denial" : "denials"}`}
                </span>
              </div>

              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  type="search"
                  value={filters.q}
                  onChange={(event) => patchFilters({ q: event.target.value })}
                  placeholder="Search reasons, verbs, prompts…"
                  className="w-full rounded-lg border border-zinc-700 bg-black py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                  aria-label="Search reroll catalog"
                />
              </label>

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-zinc-400">
                  Verb
                  <select
                    className={SELECT_CLASS}
                    value={filters.verb}
                    onChange={(event) => patchFilters({ verb: event.target.value })}
                  >
                    <option value="">All verbs</option>
                    {facets.verbs.map((verb) => (
                      <option key={verb} value={verb}>
                        {verb}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-zinc-400">
                  Reason
                  <select
                    className={SELECT_CLASS}
                    value={filters.reason}
                    onChange={(event) => patchFilters({ reason: event.target.value })}
                  >
                    <option value="">All reasons</option>
                    {facets.reasons.map((reason) => (
                      <option key={reason} value={reason}>
                        {reason}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {items.length === 0 ? (
              <div className="px-5 sm:px-6 py-10 text-sm text-zinc-400">
                No gate denials recorded yet. They appear here when generate rejects a draft and
                rolls again.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-800">
                {items.map((item) => {
                  const open = openId === item.id;
                  return (
                    <li key={item.id} data-reroll-id={item.id}>
                      <button
                        type="button"
                        className="flex w-full items-start gap-3 px-5 sm:px-6 py-4 text-left hover:bg-zinc-900/60 cursor-pointer"
                        onClick={() => setOpenId(open ? null : item.id)}
                        aria-expanded={open}
                      >
                        <ChevronRight
                          className={`mt-0.5 h-4 w-4 shrink-0 text-zinc-500 transition-transform ${
                            open ? "rotate-90" : ""
                          }`}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-white">{item.reason}</span>
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] uppercase tracking-wide ${
                                item.will_reroll
                                  ? "border-amber-500/40 text-amber-200"
                                  : "border-rose-500/40 text-rose-200"
                              }`}
                            >
                              {rerollOutcomeLabel(item)}
                            </span>
                            {rerollBanChipLabel(item) ? (
                              <span
                                data-reroll-ban-chip
                                className="rounded-md border border-fuchsia-500/40 bg-fuchsia-500/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-fuchsia-200"
                                title={item.ban_id ? `Ban id ${item.ban_id}` : undefined}
                              >
                                {rerollBanChipLabel(item)}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-sm text-zinc-300 truncate">{item.line1_prompt}</p>
                          <p className="text-xs text-zinc-500 font-mono">
                            {item.verb || "—"} · {item.tense || "—"} · {item.subject || "—"} · attempt{" "}
                            {item.attempt}/{item.max_attempts}
                          </p>
                        </div>
                        <time className="shrink-0 text-[11px] text-zinc-500 font-mono">
                          {item.created_at.slice(0, 19).replace("T", " ")}
                        </time>
                      </button>
                      {open ? (
                        <div className="border-t border-zinc-900 bg-black/40 px-5 sm:px-6 py-4 space-y-3 text-sm">
                          <dl className="grid gap-2 sm:grid-cols-2 text-zinc-300">
                            {item.catalog_key ? (
                              <div className="sm:col-span-2">
                                <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                  Catalog key
                                </dt>
                                <dd className="font-mono text-xs break-all text-zinc-400">
                                  {item.catalog_key}
                                </dd>
                              </div>
                            ) : null}
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                Clause
                              </dt>
                              <dd>{item.clause_form || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                Frame
                              </dt>
                              <dd>{item.frame || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                Complement
                              </dt>
                              <dd>{item.complement || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                Provider
                              </dt>
                              <dd>{item.llm_provider || "—"}</dd>
                            </div>
                            {item.ban_applied ? (
                              <div className="sm:col-span-2">
                                <dt className="text-xs uppercase tracking-wide text-zinc-500">
                                  Permanent ban
                                </dt>
                                <dd className="text-fuchsia-200">
                                  {item.ban_label || item.ban_kind || "Applied"}
                                  {item.ban_id ? (
                                    <span className="ml-2 font-mono text-[11px] text-zinc-500">
                                      {item.ban_id}
                                    </span>
                                  ) : null}
                                </dd>
                              </div>
                            ) : null}
                          </dl>
                          <div>
                            <div className="text-xs uppercase tracking-wide text-zinc-500 mb-1">
                              Canonical Line 1
                            </div>
                            <p className="text-zinc-200">{item.expected_line1 || "—"}</p>
                          </div>
                          <div>
                            <div className="text-xs uppercase tracking-wide text-zinc-500 mb-1">
                              Canonical Line 2
                            </div>
                            <p className="text-zinc-200">{item.expected_line2 || "—"}</p>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </PageLoading>
  );
}
