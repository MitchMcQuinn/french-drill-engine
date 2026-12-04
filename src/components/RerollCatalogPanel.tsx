"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PageLoading } from "@/components/LoadingArrows";
import { roleAtLeast, type AppRole } from "@/lib/access";
import type { GateRerollRecord } from "@/db/repository";
import {
  EMPTY_REROLL_FACETS,
  EMPTY_REROLL_FILTERS,
  filterRerollCatalogItems,
  rerollCatalogFacets,
  rerollCatalogPageBlurb,
  rerollOutcomeLabel,
  type RerollCatalogFacets,
  type RerollCatalogFilters,
} from "@/lib/reroll-catalog-ux";

const SELECT_CLASS =
  "w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white";

export function RerollCatalogPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [allItems, setAllItems] = useState<GateRerollRecord[] | null>(null);
  const [facets, setFacets] = useState<RerollCatalogFacets>(EMPTY_REROLL_FACETS);
  const [filters, setFilters] = useState<RerollCatalogFilters>(EMPTY_REROLL_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchNote, setBatchNote] = useState<string | null>(null);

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

  const reloadCatalog = useCallback(() => {
    return fetch("/api/rerolls")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load the reroll catalog.");
        setAllItems(data.items ?? []);
        setFacets(data.facets ?? rerollCatalogFacets(data.items ?? []));
      })
      .catch((err: Error) => {
        setError(err.message);
        setAllItems([]);
        setFacets(EMPTY_REROLL_FACETS);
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

  function patchFilters(patch: Partial<RerollCatalogFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setOpenId(null);
  }

  async function runBatchGenerate(count: number) {
    setBatchRunning(true);
    setBatchNote(null);
    setError(null);
    try {
      const res = await fetch("/api/rerolls/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Batch generate failed.");
      setBatchNote(
        `Generated ${data.completed}/${data.requested}. Denials logged: ${data.denials_logged}.` +
          (data.deny_reasons && Object.keys(data.deny_reasons).length
            ? ` Top reasons: ${Object.entries(data.deny_reasons as Record<string, number>)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3)
                .map(([reason, n]) => `${reason} (${n})`)
                .join(", ")}.`
            : "")
      );
      await reloadCatalog();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch generate failed.");
    } finally {
      setBatchRunning(false);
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
              {batchRunning ? "Generating 100…" : "Generate 100 exercises"}
            </button>
          </div>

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
