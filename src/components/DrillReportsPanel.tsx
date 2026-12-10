"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PageLoading } from "@/components/LoadingArrows";
import type { DrillReportRecord } from "@/lib/repo/drill-reports";

export function DrillReportsPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [reports, setReports] = useState<DrillReportRecord[]>([]);
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (status: typeof filter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports?status=${encodeURIComponent(status)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load reports.");
      setReports(data.reports ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load reports.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: string }) => {
        if (me.role !== "super_admin") {
          window.location.replace("/");
          return;
        }
        setAllowed(true);
      })
      .catch(() => setAllowed(false));
  }, []);

  useEffect(() => {
    if (!allowed) return;
    void load(filter);
  }, [allowed, filter, load]);

  const selected = reports.find((report) => report.id === selectedId) ?? reports[0] ?? null;

  useEffect(() => {
    if (selected && selectedId !== selected.id) setSelectedId(selected.id);
  }, [selected, selectedId]);

  const setStatus = async (id: string, status: "open" | "resolved") => {
    setError(null);
    const res = await fetch("/api/reports", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not update that report.");
      return;
    }
    await load(filter);
  };

  if (allowed === false) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Reports</h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          Drill issues classmates filed from Practice Log — no GitHub login required.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(["open", "resolved", "all"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={`rounded-md px-2.5 py-1 text-xs capitalize ${
              filter === value ? "bg-white text-black" : "bg-zinc-900 text-zinc-400 hover:text-white"
            }`}
          >
            {value}
          </button>
        ))}
      </div>

      {error ? <p className="text-sm text-rose-300">{error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="rounded-xl border border-zinc-800 overflow-hidden">
          <PageLoading loading={loading} label="Loading reports" className="py-8" size="sm">
            {reports.length === 0 ? (
              <p className="p-4 text-sm text-zinc-500">No reports in this view.</p>
            ) : (
              <ul className="divide-y divide-zinc-800">
                {reports.map((report) => (
                  <li key={report.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(report.id)}
                      className={`w-full px-3 py-2.5 text-left ${
                        selected?.id === report.id ? "bg-zinc-900" : "hover:bg-zinc-950"
                      }`}
                    >
                      <div className="text-sm text-white truncate">{report.verb || "Drill"}</div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        {report.tense} · {report.status}
                      </div>
                      <div className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                        {report.message}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </PageLoading>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3 min-h-[20rem]">
          {!selected ? (
            <p className="text-sm text-zinc-500">Select a report to review.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">{selected.title}</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selected.reporter_email || "unknown reporter"} ·{" "}
                    {new Date(selected.created_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selected.status === "open" ? (
                    <button
                      type="button"
                      onClick={() => void setStatus(selected.id, "resolved")}
                      className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200"
                    >
                      Mark resolved
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void setStatus(selected.id, "open")}
                      className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:text-white"
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>
              {selected.github_issue_url ? (
                <p className="text-xs text-zinc-400">
                  Also on{" "}
                  <a
                    href={selected.github_issue_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-white underline underline-offset-2"
                  >
                    GitHub #{selected.github_issue_number}
                  </a>
                </p>
              ) : null}
              <pre className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-black p-3 text-xs text-zinc-300 overflow-x-auto">
                {selected.body}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
