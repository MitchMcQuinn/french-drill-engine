"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, RotateCcw } from "lucide-react";
import type { EngineConfigRecord, NodeCategory, NodeRecord } from "@/lib/types";
import { computeCandidateProbabilities } from "@/lib/engine/weighting";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  configGuardrailsHandoff,
  configLexiconHandoff,
  configPageBlurb,
  GRAMMAR_CATEGORY_OPTIONS,
  sortConfigSubjectNodes,
} from "@/lib/config-ux";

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

  const activeCategoryMeta = GRAMMAR_CATEGORY_OPTIONS.find((c) => c.key === activeCat);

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
        <span>Loading grammar...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">Grammar</h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            {configPageBlurb()} {configLexiconHandoff()}{" "}
            <Link
              href="/lexicon"
              data-config-lexicon-handoff
              className="text-zinc-200 underline underline-offset-2 hover:text-white"
            >
              Open Lexicon
            </Link>{" "}
            {configGuardrailsHandoff()}{" "}
            <Link
              href="/guardrails"
              data-config-guardrails-handoff
              className="text-zinc-200 underline underline-offset-2 hover:text-white"
            >
              Open Guardrails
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

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="grid sm:grid-cols-2 gap-px bg-zinc-800 border-b border-zinc-800">
          {GRAMMAR_CATEGORY_OPTIONS.map((cat) => {
            const active = activeCat === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                data-grammar-category={cat.key}
                onClick={() => setActiveCat(cat.key)}
                className={`text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  active ? "bg-white text-black" : "bg-black text-zinc-300 hover:text-white hover:bg-zinc-900"
                }`}
              >
                <span className="block text-sm font-medium">{cat.label}</span>
                <span
                  data-grammar-category-purpose={cat.key}
                  className={`block text-xs mt-1 leading-relaxed ${
                    active ? "text-zinc-600" : "text-zinc-500"
                  }`}
                >
                  {cat.purpose}
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-5 py-2.5 border-b border-zinc-900 bg-zinc-950 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-zinc-300">{activeCategoryMeta?.label}</span>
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
