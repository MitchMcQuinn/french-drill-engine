"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { PageLoading } from "@/components/LoadingArrows";
import {
  GRAMMAR_CATEGORY_OPTIONS,
  LEXICON_NODE_CATEGORIES,
  sortConfigSubjectNodes,
} from "@/lib/config-ux";
import type { NodeCategory, NodeRecord } from "@/lib/types";

type LevelSummary = {
  id: string;
  name: string;
  enabled_count: number;
  total_count: number;
};

type LevelDetail = LevelSummary & {
  nodes: Array<{ node_id: string; enabled: boolean }>;
};

const categoryTabs: Array<{ key: NodeCategory; label: string }> = [
  ...GRAMMAR_CATEGORY_OPTIONS.map((option) => ({ key: option.key, label: option.label })),
  ...LEXICON_NODE_CATEGORIES.map((key) => ({
    key,
    label: key.charAt(0).toUpperCase() + key.slice(1),
  })),
];

export function LevelsPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [levels, setLevels] = useState<LevelSummary[]>([]);
  const [catalog, setCatalog] = useState<NodeRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<LevelDetail | null>(null);
  const [activeCat, setActiveCat] = useState<NodeCategory>("clause_form");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadLevels = useCallback(async () => {
    const res = await fetch("/api/levels");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load levels.");
    setLevels(data.levels ?? []);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/levels?id=${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load that level.");
    setDetail(data.level);
    setSelectedId(id);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const meRes = await fetch("/api/auth/me");
        const me = await meRes.json();
        if (me.role !== "super_admin") {
          window.location.replace("/");
          return;
        }
        setAllowed(true);
        const nodesRes = await fetch("/api/nodes");
        const nodesData = await nodesRes.json();
        setCatalog(nodesData.nodes ?? []);
        await loadLevels();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load Levels.");
        setAllowed(false);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadLevels]);

  const enabledMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const row of detail?.nodes ?? []) map.set(row.node_id, row.enabled);
    return map;
  }, [detail]);

  const categoryNodes = useMemo(() => {
    const filtered = catalog.filter((node) => node.category === activeCat);
    return activeCat === "subject" ? sortConfigSubjectNodes(filtered) : filtered;
  }, [catalog, activeCat]);

  const createLevel = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/levels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create level.");
      setName("");
      await loadLevels();
      await loadDetail(data.level.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create level.");
    } finally {
      setBusy(false);
    }
  };

  const rename = async () => {
    if (!detail) return;
    const next = window.prompt("Rename level", detail.name)?.trim();
    if (!next || next === detail.name) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/levels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: detail.id, name: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not rename level.");
      setDetail(data.level);
      await loadLevels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename level.");
    } finally {
      setBusy(false);
    }
  };

  const toggleNode = async (nodeId: string, enabled: boolean) => {
    if (!detail) return;
    setDetail({
      ...detail,
      nodes: detail.nodes.some((n) => n.node_id === nodeId)
        ? detail.nodes.map((n) => (n.node_id === nodeId ? { ...n, enabled } : n))
        : [...detail.nodes, { node_id: nodeId, enabled }],
    });
    const res = await fetch("/api/levels", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: detail.id, node_id: nodeId, enabled }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not update that node.");
      await loadDetail(detail.id);
      return;
    }
    setDetail(data.level);
    await loadLevels();
  };

  const removeLevel = async (level: LevelSummary) => {
    if (!window.confirm(`Delete level “${level.name}”? Assigned classmates will regain Grammar/Lexicon.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/levels", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: level.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete level.");
      if (selectedId === level.id) {
        setSelectedId(null);
        setDetail(null);
      }
      await loadLevels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete level.");
    } finally {
      setBusy(false);
    }
  };

  if (allowed === false) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Levels</h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          Named Grammar + Lexicon presets. Assign a level on Access to lock that config for a
          classmate and hide those menus.
        </p>
      </div>

      <form
        onSubmit={createLevel}
        className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col sm:flex-row gap-2"
      >
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Class A — Passé composé"
          className="flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
          required
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-zinc-200 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Create from my config
        </button>
      </form>

      {error ? <p className="text-sm text-rose-300">{error}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="rounded-xl border border-zinc-800 overflow-hidden">
          <PageLoading loading={loading} label="Loading levels" className="py-8" size="sm">
            {levels.length === 0 ? (
              <p className="p-4 text-sm text-zinc-500">
                No levels yet. Tune Grammar/Lexicon, then create a named snapshot here.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-800">
                {levels.map((level) => (
                  <li key={level.id} className="flex items-center gap-2 px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => void loadDetail(level.id)}
                      className={`min-w-0 flex-1 text-left text-sm ${
                        selectedId === level.id ? "text-white font-medium" : "text-zinc-300"
                      }`}
                    >
                      <div className="truncate">{level.name}</div>
                      <div className="text-[11px] text-zinc-500">
                        {level.enabled_count}/{level.total_count} on
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeLevel(level)}
                      className="text-zinc-500 hover:text-white"
                      aria-label={`Delete ${level.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </PageLoading>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-4 min-h-[20rem]">
          {!detail ? (
            <p className="text-sm text-zinc-500">Select a level to edit its Grammar and Lexicon.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">{detail.name}</h2>
                  <p className="text-xs text-zinc-500">
                    {detail.enabled_count} enabled · {detail.total_count} tracked
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void rename()}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Rename
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categoryTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveCat(tab.key)}
                    className={`rounded-md px-2.5 py-1 text-xs ${
                      activeCat === tab.key
                        ? "bg-white text-black"
                        : "bg-zinc-900 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <ul className="space-y-1.5 max-h-[28rem] overflow-y-auto pr-1">
                {categoryNodes.map((node) => {
                  const enabled = enabledMap.has(node.node_id)
                    ? Boolean(enabledMap.get(node.node_id))
                    : false;
                  return (
                    <li
                      key={node.node_id}
                      className={`flex items-center gap-3 rounded-lg border border-zinc-800 px-3 py-2 ${
                        enabled ? "bg-black" : "bg-zinc-950 opacity-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(event) => void toggleNode(node.node_id, event.target.checked)}
                        className="h-4 w-4 accent-white"
                      />
                      <span className="text-sm text-white truncate">{node.lemma}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
