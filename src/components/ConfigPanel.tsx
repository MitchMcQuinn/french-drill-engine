"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Save, Sliders, Sparkles } from "lucide-react";
import type { EngineConfigRecord, NodeCategory, NodeRecord } from "@/lib/types";
import { computeCandidateProbabilities } from "@/lib/engine/weighting";

const CONFIG_CATEGORIES: Array<{ key: NodeCategory; label: string }> = [
  { key: "clause_form", label: "Roll 0: Clause Forms" },
  { key: "tense_mood", label: "Roll 1: Tenses & Moods" },
  { key: "syntactic_frame", label: "Roll 2: Syntactic Frames" },
  { key: "verb", label: "Roll 3: Verbs" },
  { key: "determiner", label: "Roll 4: Determiners (Agreement vs En)" },
  { key: "subject", label: "Roll 5: Subjects" },
  { key: "mechanic", label: "Bottleneck Mechanics" },
];

export function ConfigPanel() {
  const [config, setConfig] = useState<EngineConfigRecord | null>(null);
  const [nodes, setNodes] = useState<NodeRecord[]>([]);
  const [activeCat, setActiveCat] = useState<NodeCategory>("clause_form");
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, nodesRes] = await Promise.all([
        fetch("/api/config"),
        fetch("/api/nodes"),
      ]);
      const cfgData = await cfgRes.json();
      const nodesData = await nodesRes.json();
      setConfig(cfgData.config);
      setNodes(nodesData.nodes ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2500);
  };

  const patchConfig = async (patch: Record<string, unknown>, message: string) => {
    setSavingConfig(true);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.config) {
        setConfig(data.config);
        if (patch.apply_phase_preset || patch.reset_weights) {
          const nodesRes = await fetch("/api/nodes");
          const nodesData = await nodesRes.json();
          setNodes(nodesData.nodes ?? []);
        }
        flashStatus(message);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const updateSingleNode = async (
    nodeId: string,
    patch: { enabled?: boolean; static_weight?: number; dynamic_weight?: number }
  ) => {
    // Optimistic update
    setNodes((prev) =>
      prev.map((n) =>
        n.node_id === nodeId
          ? {
              ...n,
              config: {
                enabled: patch.enabled ?? n.config.enabled,
                static_weight: patch.static_weight ?? n.config.static_weight,
                dynamic_weight: patch.dynamic_weight ?? n.config.dynamic_weight,
              },
            }
          : n
      )
    );

    await fetch(`/api/nodes/${encodeURIComponent(nodeId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  };

  const categoryNodes = useMemo(
    () => nodes.filter((n) => n.category === activeCat),
    [nodes, activeCat]
  );

  // Compute live effective selection probabilities for enabled nodes in this bucket
  const probabilityMap = useMemo(() => {
    if (!config) return new Map<string, number>();
    const enabled = categoryNodes.filter((n) => n.config.enabled);
    const probs = computeCandidateProbabilities(enabled, config.mode, {
      floorPct: config.dynamic_floor_pct,
      ceilingPct: config.dynamic_ceiling_pct,
    });
    const map = new Map<string, number>();
    enabled.forEach((n, idx) => map.set(n.node_id, Number((probs[idx] * 100).toFixed(1))));
    return map;
  }, [categoryNodes, config]);

  if (loading || !config) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
        <span>Loading engine configuration...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Configuration &amp; Weighting Modes
          </h1>
          <p className="text-sm text-slate-500">
            Switch between Static manual repetition and Dynamic bottleneck targeting, or apply a delivery phase preset.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {statusMsg && (
            <span className="px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
              {statusMsg}
            </span>
          )}
          <button
            type="button"
            disabled={savingConfig}
            onClick={() => patchConfig({ reset_weights: true }, "Restored seed default weights")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-medium cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>
      </div>

      {/* Mode Selection & Guardrails */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Mode A vs Mode B */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sliders className="h-4 w-4 text-indigo-600" />
              Weighting Mode
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchConfig({ apply_phase_preset: 1 }, "Phase 1 MVP preset applied (Compound Tenses + Static)")
                }
                className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                  config.active_phase === 1
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Phase 1 Preset
              </button>
              <button
                type="button"
                onClick={() =>
                  patchConfig({ apply_phase_preset: 3 }, "Full Phase 1–3 preset applied (All Clauses + Dynamic)")
                }
                className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                  config.active_phase === 3
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Full Phase 1–3
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => patchConfig({ mode: "static" }, "Switched to Mode A: Static Mode")}
              className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer ${
                config.mode === "static"
                  ? "border-indigo-600 bg-indigo-50/40"
                  : "border-slate-200 hover:border-slate-300 bg-white"
              }`}
            >
              <div className="font-semibold text-slate-900 text-sm">
                Mode A: Static Mode
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Manually toggle grammatical nodes On/Off and assign explicit 0–100 numeric weights to force repetition on chosen targets.
              </p>
            </button>

            <button
              type="button"
              onClick={() => patchConfig({ mode: "dynamic" }, "Switched to Mode B: Dynamic Mode")}
              className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer ${
                config.mode === "dynamic"
                  ? "border-amber-500 bg-amber-50/50"
                  : "border-slate-200 hover:border-slate-300 bg-white"
              }`}
            >
              <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                Mode B: Dynamic Mode
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Auto-calculates probabilities from historical error rates via targeted credit assignment with floor/ceiling guardrails.
              </p>
            </button>
          </div>
        </div>

        {/* Dynamic Guardrails */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Dynamic Guardrails</h2>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() =>
                patchConfig(
                  {
                    dynamic_floor_pct: config.dynamic_floor_pct,
                    dynamic_ceiling_pct: config.dynamic_ceiling_pct,
                    decay_alpha: config.decay_alpha,
                  },
                  "Saved dynamic guardrails"
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
            >
              <Save className="h-3 w-3" />
              Save
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Floor Baseline</span>
                <span className="font-mono">{config.dynamic_floor_pct}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={20}
                value={config.dynamic_floor_pct}
                onChange={(e) =>
                  setConfig({ ...config, dynamic_floor_pct: Number(e.target.value) })
                }
                className="w-full accent-indigo-600"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Ceiling Cap</span>
                <span className="font-mono">{config.dynamic_ceiling_pct}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={75}
                value={config.dynamic_ceiling_pct}
                onChange={(e) =>
                  setConfig({ ...config, dynamic_ceiling_pct: Number(e.target.value) })
                }
                className="w-full accent-indigo-600"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Decay / Boost Alpha</span>
                <span className="font-mono">{config.decay_alpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={10}
                max={70}
                value={Math.round(config.decay_alpha * 100)}
                onChange={(e) =>
                  setConfig({ ...config, decay_alpha: Number(e.target.value) / 100 })
                }
                className="w-full accent-indigo-600"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Category Tabs + Per-Node Weight Editor */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-1.5 overflow-x-auto bg-slate-50">
          {CONFIG_CATEGORIES.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setActiveCat(cat.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeCat === cat.key
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-slate-100">
          {categoryNodes.map((node) => {
            const prob = probabilityMap.get(node.node_id) ?? 0;
            return (
              <div
                key={node.node_id}
                className={`px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  node.config.enabled ? "bg-white" : "bg-slate-50/70 opacity-65"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={node.config.enabled}
                    onChange={(e) => updateSingleNode(node.node_id, { enabled: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900">{node.lemma}</span>
                      <span className="font-mono text-[11px] text-slate-400">{node.node_id}</span>
                    </div>
                    {typeof node.metadata.description === "string" && (
                      <p className="text-xs text-slate-500 truncate max-w-xl">
                        {node.metadata.description}
                      </p>
                    )}
                    {typeof node.metadata.gloss === "string" && (
                      <p className="text-xs text-slate-500">{node.metadata.gloss}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-500 w-12">Static</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(node.config.static_weight)}
                      onChange={(e) =>
                        updateSingleNode(node.node_id, { static_weight: Number(e.target.value) })
                      }
                      className="w-28 accent-indigo-600"
                    />
                    <span className="font-mono text-xs w-8 text-right text-slate-700">
                      {Math.round(node.config.static_weight)}
                    </span>
                  </div>

                  <div className="text-xs font-mono text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                    Dyn: {node.config.dynamic_weight.toFixed(1)}
                  </div>

                  <div className="text-xs font-mono font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded w-20 text-center">
                    {node.config.enabled ? `${prob}%` : "OFF"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
