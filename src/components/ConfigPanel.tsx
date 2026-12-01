"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Save, Sliders, Sparkles } from "lucide-react";
import type { EngineConfigRecord, NodeCategory, NodeRecord } from "@/lib/types";
import { computeCandidateProbabilities } from "@/lib/engine/weighting";
import { InfoTooltip } from "@/components/InfoTooltip";

const CONFIG_CATEGORIES: Array<{ key: NodeCategory; label: string; tip: string }> = [
  {
    key: "clause_form",
    label: "Clause Forms",
    tip: "Controls sentence structures such as declarative, negative, interrogative, imperative, passive, and relative clauses.",
  },
  {
    key: "tense_mood",
    label: "Tenses & Moods",
    tip: "Selects which French tenses and moods can be practiced (compound tenses like passé composé, periphrastic futur proche, or simple tenses like présent de l'indicatif and imparfait).",
  },
  {
    key: "syntactic_frame",
    label: "Syntactic Frames",
    tip: "Grammatical patterns: core être/avoir conjugation (no pronoun rewrite), labile verbs switching between être and avoir, or reflexive verbs paired with prepositions.",
  },
  {
    key: "verb",
    label: "Verbs",
    tip: "Enable, disable, or weight specific verbs in your active practice rotation.",
  },
  {
    key: "determiner",
    label: "Determiners",
    tip: "Balances definite articles (le/la/les → past participle agreement) against en-triggering articles. Countable objects get un/une (descendre un dictionnaire); mass/food may get partitive du/de la (acheter du fromage).",
  },
  {
    key: "subject",
    label: "Subjects",
    tip: "Controls masculine/feminine and singular/plural subjects to test gender and number agreement.",
  },
  {
    key: "mechanic",
    label: "Grammar Mechanics",
    tip: "High-friction rules tracked individually by Dynamic Mode when grading mistakes.",
  },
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

  const activeCategoryMeta = CONFIG_CATEGORIES.find((c) => c.key === activeCat);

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
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading configuration...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
            Configuration &amp; Weights
          </h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Control which grammatical elements are active and how frequently each target appears.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {statusMsg && (
            <span className="px-3 py-1.5 rounded-md bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 text-xs font-mono">
              {statusMsg}
            </span>
          )}
          <button
            type="button"
            disabled={savingConfig}
            onClick={() => patchConfig({ reset_weights: true }, "Defaults restored")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-zinc-700 bg-black text-zinc-200 hover:border-white hover:text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>
      </div>

      {/* Mode Selection & Guardrails */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Mode A vs Mode B */}
        <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-zinc-950 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sliders className="h-4 w-4 text-zinc-400" />
              <span>Weighting Mode</span>
              <InfoTooltip text="Choose whether exercise frequencies follow your manual sliders (Static) or automatically focus on mistakes from your history (Dynamic)." />
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchConfig({ apply_phase_preset: 1 }, "Core Compound preset applied")
                }
                className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                  config.active_phase === 1
                    ? "bg-white border-white text-black"
                    : "bg-black border-zinc-700 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                Core Compound
              </button>
              <button
                type="button"
                onClick={() =>
                  patchConfig({ apply_phase_preset: 3 }, "Full Grammar preset applied")
                }
                className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                  config.active_phase === 3
                    ? "bg-white border-white text-black"
                    : "bg-black border-zinc-700 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                Full Grammar
              </button>
              <InfoTooltip text="'Core Compound' focuses on declarative sentences with passé composé, plus-que-parfait, and infinitif passé. 'Full Grammar' unlocks all tenses and clause transformations." />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => patchConfig({ mode: "static" }, "Switched to Static Mode")}
              className={`text-left p-4 rounded-lg border transition-all cursor-pointer ${
                config.mode === "static"
                  ? "border-white bg-black"
                  : "border-zinc-800 hover:border-zinc-600 bg-black/50"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-sm">Static Mode</span>
                {config.mode === "static" && (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white text-black">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Toggle items On/Off and assign manual 0–100 numeric weights to drill specific targets on demand.
              </p>
            </button>

            <button
              type="button"
              onClick={() => patchConfig({ mode: "dynamic" }, "Switched to Dynamic Mode")}
              className={`text-left p-4 rounded-lg border transition-all cursor-pointer ${
                config.mode === "dynamic"
                  ? "border-amber-400 bg-black"
                  : "border-zinc-800 hover:border-zinc-600 bg-black/50"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white text-sm flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Dynamic Mode
                </span>
                {config.mode === "dynamic" && (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-400 text-black">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Automatically raises priority on rules you miss and decays mastered items back toward the baseline floor.
              </p>
            </button>
          </div>
        </div>

        {/* Dynamic Guardrails */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <span>Adaptive Guardrails</span>
              <InfoTooltip text="Safety limits applied in Dynamic Mode so mastered rules never completely vanish and weak spots never trap you in an infinite loop." />
            </h2>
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
                  "Guardrails saved"
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white text-black text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              <Save className="h-3 w-3" />
              Save
            </button>
          </div>

          <div className="space-y-3.5 text-xs">
            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  Floor Baseline
                  <InfoTooltip text="Minimum probability (%) every enabled option retains in Dynamic Mode so mastered concepts still resurface for retention." />
                </span>
                <span className="font-mono text-white">{config.dynamic_floor_pct}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={20}
                value={config.dynamic_floor_pct}
                onChange={(e) =>
                  setConfig({ ...config, dynamic_floor_pct: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  Ceiling Cap
                  <InfoTooltip text="Maximum probability (%) any single struggling option can reach in Dynamic Mode, preventing monotonous repetition." />
                </span>
                <span className="font-mono text-white">{config.dynamic_ceiling_pct}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={75}
                value={config.dynamic_ceiling_pct}
                onChange={(e) =>
                  setConfig({ ...config, dynamic_ceiling_pct: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  Adaptation Rate (α)
                  <InfoTooltip text="Controls how aggressively dynamic weights jump after a mistake and decay after correct answers. Higher values react faster to recent drills." />
                </span>
                <span className="font-mono text-white">{config.decay_alpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={10}
                max={70}
                value={Math.round(config.decay_alpha * 100)}
                onChange={(e) =>
                  setConfig({ ...config, decay_alpha: Number(e.target.value) / 100 })
                }
                className="w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Category Tabs + Per-Node Weight Editor */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="border-b border-zinc-800 px-4 py-3 flex items-center gap-1.5 overflow-x-auto bg-black">
          {CONFIG_CATEGORIES.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setActiveCat(cat.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeCat === cat.key
                  ? "bg-white text-black"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Column explainer bar */}
        <div className="px-5 py-2.5 border-b border-zinc-900 bg-zinc-950 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-zinc-300">{activeCategoryMeta?.label}</span>
            {activeCategoryMeta && <InfoTooltip text={activeCategoryMeta.tip} />}
          </div>
          <div className="flex items-center gap-4">
            {config.mode === "static" ? (
              <span className="inline-flex items-center gap-1">
                STATIC (0–100)
                <InfoTooltip text="Manual relative weight used in Static Mode. Setting 0 disables selection without unchecking." />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                DYNAMIC
                <InfoTooltip text="Adaptive priority score (5–100) updated automatically from your historical accuracy." />
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              CHANCE
              <InfoTooltip text="Effective selection probability (%) within this category under the active mode and guardrails." />
            </span>
          </div>
        </div>

        <div className="divide-y divide-zinc-900">
          {categoryNodes.map((node) => {
            const prob = probabilityMap.get(node.node_id) ?? 0;
            return (
              <div
                key={node.node_id}
                className={`px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-opacity ${
                  node.config.enabled ? "bg-black" : "bg-zinc-950 opacity-45"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={node.config.enabled}
                    onChange={(e) => updateSingleNode(node.node_id, { enabled: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded border-zinc-600 bg-black accent-white cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm text-white">{node.lemma}</span>
                    </div>
                    {typeof node.metadata.description === "string" && (
                      <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                        {node.metadata.description}
                      </p>
                    )}
                    {typeof node.metadata.example === "string" && (
                      <p className="text-xs text-zinc-200 mt-1.5 inline-flex items-baseline gap-1.5 bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          Ex:
                        </span>
                        <span className="italic">{node.metadata.example}</span>
                      </p>
                    )}
                    {typeof node.metadata.gloss === "string" && (
                      <p className="text-xs text-zinc-400 mt-0.5">{node.metadata.gloss}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0 pl-7 md:pl-0">
                  {config.mode === "static" ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-zinc-500 w-11">STATIC</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(node.config.static_weight)}
                        onChange={(e) =>
                          updateSingleNode(node.node_id, { static_weight: Number(e.target.value) })
                        }
                        className="w-28"
                      />
                      <span className="font-mono text-xs w-7 text-right text-zinc-200">
                        {Math.round(node.config.static_weight)}
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs font-mono text-amber-300 bg-zinc-950 border border-zinc-800 px-2.5 py-0.5 rounded">
                      DYN {node.config.dynamic_weight.toFixed(1)}
                    </div>
                  )}

                  <div className="text-xs font-mono font-semibold text-white bg-zinc-900 border border-zinc-700 px-2.5 py-0.5 rounded w-18 text-center">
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
