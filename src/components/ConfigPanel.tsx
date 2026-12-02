"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, RotateCcw, Save } from "lucide-react";
import type { EngineConfigRecord, NodeCategory, NodeRecord } from "@/lib/types";
import { computeCandidateProbabilities } from "@/lib/engine/weighting";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  adaptationAlphaToSlider,
  adaptationHighLabel,
  adaptationLowLabel,
  adaptationRateIncreaseHint,
  adaptationSliderTitle,
  adaptationValueLabel,
  ceilingCapIncreaseHint,
  ceilingHighLabel,
  ceilingLowLabel,
  ceilingSliderTitle,
  ceilingValueLabel,
  clampCeilingPct,
  clampFloorPct,
  configLexiconHandoff,
  configPageBlurb,
  floorBaselineIncreaseHint,
  floorHighLabel,
  floorLowLabel,
  floorSliderTitle,
  floorValueLabel,
  GUARDRAIL_RANGES,
  guardrailsRangeBlurb,
  sliderToAdaptationAlpha,
  sortConfigSubjectNodes,
} from "@/lib/config-ux";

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
    key: "subject",
    label: "Subjects",
    tip: "Named people and subject pronouns (je, tu, il, elle, on, nous, vous, ils, elles). Turn items on or off to choose who appears in drills.",
  },
  {
    key: "mechanic",
    label: "Grammar Mechanics",
    tip: "High-friction rules tracked individually when grading mistakes.",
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
        if (patch.reset_weights) {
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

  const categoryNodes = useMemo(() => {
    const filtered = nodes.filter((n) => n.category === activeCat);
    return activeCat === "subject" ? sortConfigSubjectNodes(filtered) : filtered;
  }, [nodes, activeCat]);

  const activeCategoryMeta = CONFIG_CATEGORIES.find((c) => c.key === activeCat);

  const probabilityMap = useMemo(() => {
    if (!config) return new Map<string, number>();
    const enabled = categoryNodes.filter((n) => n.config.enabled);
    const probs = computeCandidateProbabilities(enabled, {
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
            {configPageBlurb()} {configLexiconHandoff()}{" "}
            <Link
              href="/lexicon"
              data-config-lexicon-handoff
              className="text-zinc-200 underline underline-offset-2 hover:text-white"
            >
              Open Lexicon
            </Link>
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

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <span>Adaptive Guardrails</span>
              <InfoTooltip text="How much of each session goes to known vs weak topics, and how quickly that mix moves after each answer." />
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

          <div className="grid gap-4 md:grid-cols-3 text-xs">
            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  {floorSliderTitle()}
                  <InfoTooltip text="Minimum share of practice every enabled topic keeps, so things you already know still come back." />
                </span>
                <span className="font-mono text-white">
                  {floorValueLabel(config.dynamic_floor_pct)}
                </span>
              </div>
              <input
                type="range"
                min={GUARDRAIL_RANGES.floorPct.min}
                max={GUARDRAIL_RANGES.floorPct.max}
                step={GUARDRAIL_RANGES.floorPct.step}
                value={clampFloorPct(config.dynamic_floor_pct)}
                onChange={(e) => {
                  const floor = clampFloorPct(Number(e.target.value));
                  setConfig({
                    ...config,
                    dynamic_floor_pct: floor,
                    dynamic_ceiling_pct: clampCeilingPct(config.dynamic_ceiling_pct, floor),
                  });
                }}
                className="w-full"
              />
              <div
                data-config-guardrail-ends="floor"
                className="mt-1 flex justify-between gap-2 text-[10px] text-zinc-500"
              >
                <span>
                  {floorLowLabel()} · {GUARDRAIL_RANGES.floorPct.min}%
                </span>
                <span className="text-right">
                  {floorHighLabel()} · {GUARDRAIL_RANGES.floorPct.max}%
                </span>
              </div>
              <p
                data-config-guardrail-hint="floor"
                className="mt-1.5 text-[11px] leading-relaxed text-zinc-500"
              >
                {floorBaselineIncreaseHint()}
              </p>
            </div>

            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  {ceilingSliderTitle()}
                  <InfoTooltip text="Maximum share of practice any one weak topic can take, so a miss does not take over the session." />
                </span>
                <span className="font-mono text-white">
                  {ceilingValueLabel(config.dynamic_ceiling_pct)}
                </span>
              </div>
              <input
                type="range"
                min={GUARDRAIL_RANGES.ceilingPct.min}
                max={GUARDRAIL_RANGES.ceilingPct.max}
                step={GUARDRAIL_RANGES.ceilingPct.step}
                value={clampCeilingPct(config.dynamic_ceiling_pct, config.dynamic_floor_pct)}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    dynamic_ceiling_pct: clampCeilingPct(
                      Number(e.target.value),
                      config.dynamic_floor_pct
                    ),
                  })
                }
                className="w-full"
              />
              <div
                data-config-guardrail-ends="ceiling"
                className="mt-1 flex justify-between gap-2 text-[10px] text-zinc-500"
              >
                <span>
                  {ceilingLowLabel()} · {GUARDRAIL_RANGES.ceilingPct.min}%
                </span>
                <span className="text-right">
                  {ceilingHighLabel()} · {GUARDRAIL_RANGES.ceilingPct.max}%
                </span>
              </div>
              <p
                data-config-guardrail-hint="ceiling"
                className="mt-1.5 text-[11px] leading-relaxed text-zinc-500"
              >
                {ceilingCapIncreaseHint()}
              </p>
            </div>

            <div>
              <div className="flex justify-between font-medium text-zinc-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  {adaptationSliderTitle()}
                  <InfoTooltip text="How quickly the mix of exercises shifts after a right or wrong answer. Slow holds the mix; fast reacts right away." />
                </span>
                <span className="font-mono text-white">
                  {adaptationValueLabel(config.decay_alpha)}
                </span>
              </div>
              <input
                type="range"
                min={GUARDRAIL_RANGES.adaptationPct.min}
                max={GUARDRAIL_RANGES.adaptationPct.max}
                step={GUARDRAIL_RANGES.adaptationPct.step}
                value={adaptationAlphaToSlider(config.decay_alpha)}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    decay_alpha: sliderToAdaptationAlpha(Number(e.target.value)),
                  })
                }
                className="w-full"
              />
              <div
                data-config-guardrail-ends="adaptation"
                className="mt-1 flex justify-between gap-2 text-[10px] text-zinc-500"
              >
                <span>
                  {adaptationLowLabel()} · {GUARDRAIL_RANGES.adaptationPct.min}
                </span>
                <span className="text-right">
                  {adaptationHighLabel()} · {GUARDRAIL_RANGES.adaptationPct.max}
                </span>
              </div>
              <p
                data-config-guardrail-hint="adaptation"
                className="mt-1.5 text-[11px] leading-relaxed text-zinc-500"
              >
                {adaptationRateIncreaseHint()}
              </p>
            </div>
          </div>
          <p data-config-guardrail-range-blurb className="text-[11px] leading-relaxed text-zinc-500">
            {guardrailsRangeBlurb()}
          </p>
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
            <span className="inline-flex items-center gap-1">
              PRIORITY
              <InfoTooltip text="Adaptive priority score (5–100) updated automatically from your historical accuracy." />
            </span>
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
                  <div className="text-xs font-mono text-amber-300 bg-zinc-950 border border-zinc-800 px-2.5 py-0.5 rounded">
                    {node.config.dynamic_weight.toFixed(1)}
                  </div>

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
