"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { roleAtLeast, type AppRole } from "@/lib/access";
import {
  catalogPageBlurb,
  EMPTY_CATALOG_FACETS,
  EMPTY_CATALOG_FILTERS,
  filterCatalogItems,
  type CatalogFacets,
  type CatalogFilters,
  type CatalogListItem,
  type CatalogStatusFilter,
} from "@/lib/catalog-ux";

const STATUS_OPTIONS: { id: CatalogStatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "approved", label: "Approved" },
  { id: "pending", label: "Pending" },
];

const SELECT_CLASS =
  "w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white";

export function CatalogPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [allItems, setAllItems] = useState<CatalogListItem[] | null>(null);
  const [facets, setFacets] = useState<CatalogFacets>(EMPTY_CATALOG_FACETS);
  const [filters, setFilters] = useState<CatalogFilters>(EMPTY_CATALOG_FILTERS);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!allowed) return;
    void fetch("/api/catalog")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load the catalog.");
        setAllItems(data.items ?? []);
        setFacets(data.facets ?? EMPTY_CATALOG_FACETS);
      })
      .catch((err: Error) => {
        setError(err.message);
        setAllItems([]);
      });
  }, [allowed]);

  const items = useMemo(
    () => (allItems ? filterCatalogItems(allItems, filters) : null),
    [allItems, filters]
  );

  function patchFilters(patch: Partial<CatalogFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setOpenKey(null);
  }

  if (allowed !== true || !items) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading catalog...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-catalog>
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">Catalog</h1>
        <p className="text-sm text-zinc-400 mt-0.5">{catalogPageBlurb()}</p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-800 space-y-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold text-white">Saved drills</h2>
            <InfoTooltip text="Exercises land here after a correct grade. Filter by verb, tense, clause, or frame, or search the prompt text." />
            <span className="ml-auto text-xs font-mono text-zinc-500">
              {items.length !== (allItems?.length ?? 0)
                ? `${items.length} of ${allItems?.length} exercises`
                : `${items.length} ${items.length === 1 ? "exercise" : "exercises"}`}
            </span>
          </div>

          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={filters.q}
              onChange={(event) => patchFilters({ q: event.target.value })}
              placeholder="Search prompts, verbs, answers..."
              className="w-full rounded-lg border border-zinc-700 bg-black py-2 pl-9 pr-3 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
              aria-label="Search catalog"
            />
          </label>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Approval status">
            {STATUS_OPTIONS.map((option) => {
              const active = filters.status === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => patchFilters({ status: option.id })}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    active
                      ? "border-white bg-white text-black"
                      : "border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <FilterSelect
              label="Verb"
              value={filters.verb}
              options={facets.verbs}
              allLabel="All verbs"
              onChange={(verb) => patchFilters({ verb })}
            />
            <FilterSelect
              label="Tense"
              value={filters.tense}
              options={facets.tenses}
              allLabel="All tenses"
              onChange={(tense) => patchFilters({ tense })}
            />
            <FilterSelect
              label="Clause"
              value={filters.clause}
              options={facets.clauses}
              allLabel="All clauses"
              onChange={(clause) => patchFilters({ clause })}
            />
            <FilterSelect
              label="Frame"
              value={filters.frame}
              options={facets.frames}
              allLabel="All frames"
              onChange={(frame) => patchFilters({ frame })}
            />
          </div>
        </div>

        {error ? (
          <div className="p-10 text-center text-sm text-zinc-400">{error}</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            {allItems?.length
              ? "No exercises match those filters."
              : "No exercises in the catalog yet. A drill is saved here after a correct grade."}
          </div>
        ) : (
          <div className="divide-y divide-zinc-900">
            {items.map((item) => (
              <CatalogRow
                key={item.catalog_key}
                item={item}
                open={openKey === item.catalog_key}
                onToggle={() =>
                  setOpenKey((current) => (current === item.catalog_key ? null : item.catalog_key))
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  allLabel,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  allLabel: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-mono uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function CatalogRow({
  item,
  open,
  onToggle,
}: {
  item: CatalogListItem;
  open: boolean;
  onToggle: () => void;
}) {
  const meta = [item.tense, item.clause, item.frame].filter(Boolean).join(" · ");
  return (
    <div data-catalog-row>
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left px-5 sm:px-6 py-3.5 hover:bg-zinc-900/60 cursor-pointer flex items-start gap-3"
        aria-expanded={open}
      >
        <ChevronRight
          className={`mt-0.5 h-4 w-4 shrink-0 text-zinc-500 transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-medium text-white truncate">{item.verb || "Untitled drill"}</span>
            <span
              className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider ${
                item.approved ? "border-zinc-500 text-zinc-300" : "border-zinc-700 text-zinc-500"
              }`}
            >
              {item.approved ? "Approved" : "Pending"}
            </span>
          </span>
          {meta ? <span className="mt-0.5 block text-xs text-zinc-500 truncate">{meta}</span> : null}
          {item.line1_prompt ? (
            <span className="mt-1 block text-sm text-zinc-300 truncate">{item.line1_prompt}</span>
          ) : null}
        </span>
      </button>
      {open ? (
        <dl className="px-5 sm:px-6 pb-4 pl-12 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <Detail label="Line 1" value={item.line1_prompt} />
          <Detail label="Expected line 1" value={item.expected_line1} />
          <Detail label="Line 2" value={item.line2_instruction} />
          <Detail label="Expected line 2" value={item.expected_line2} />
          <Detail label="Subject" value={item.subject} />
          <Detail label="Complement" value={item.complement} />
          <Detail label="Approved by" value={item.approved_by ?? ""} />
          <Detail label="Updated" value={item.updated_at ? formatStamp(item.updated_at) : ""} />
          <div className="sm:col-span-2">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">Key</dt>
            <dd className="mt-0.5 font-mono text-xs text-zinc-400 break-all">{item.catalog_key}</dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">{label}</dt>
      <dd className="mt-0.5 text-zinc-200">{value}</dd>
    </div>
  );
}

function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
