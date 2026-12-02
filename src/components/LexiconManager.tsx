"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import type { NodeCategory, NodeRecord } from "@/lib/types";
import { InfoTooltip } from "@/components/InfoTooltip";
import { lexiconPageBlurb } from "@/lib/config-ux";
import { getSemanticTagTitle } from "@/lib/semantic-tags";

interface TabDef {
  id: string;
  label: string;
  categories: NodeCategory[];
}

const TABS: TabDef[] = [
  { id: "verb", label: "Verbs", categories: ["verb"] },
  { id: "noun", label: "Nouns", categories: ["noun"] },
  {
    id: "modifiers",
    label: "Adj / Adv / Déterminants",
    categories: ["adjective", "adverb", "determiner"],
  },
  { id: "pronoun", label: "Pronouns", categories: ["pronoun"] },
  { id: "preposition", label: "Prepositions", categories: ["preposition"] },
];

const VALENCY_SHORT_MAP = new Map<string, string>([
  ["intransitive_motion", "Intransitive"],
  ["transitive_direct", "Direct Transitive"],
  ["transitive_indirect", "Indirect Transitive"],
  ["reflexive", "Reflexive"],
  ["impersonal", "Impersonal"],
]);

export function LexiconManager() {
  const [nodes, setNodes] = useState<NodeRecord[]>([]);
  const [activeTab, setActiveTab] = useState<string>("verb");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [canDeleteVocabulary, setCanDeleteVocabulary] = useState(false);

  const loadNodes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/nodes");
      const data = await res.json();
      setNodes(data.nodes ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNodes();
  }, [loadNodes]);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: string }) => {
        setCanDeleteVocabulary(me.role === "super_admin");
      })
      .catch(() => setCanDeleteVocabulary(false));
  }, []);

  const toggleNode = async (node: NodeRecord) => {
    const nextEnabled = !node.config.enabled;
    setNodes((prev) =>
      prev.map((n) =>
        n.node_id === node.node_id
          ? { ...n, config: { ...n.config, enabled: nextEnabled } }
          : n
      )
    );
    await fetch(`/api/nodes/${encodeURIComponent(node.node_id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: nextEnabled }),
    });
  };

  const removeNode = async (nodeId: string) => {
    setNodes((prev) => prev.filter((n) => n.node_id !== nodeId));
    await fetch(`/api/nodes/${encodeURIComponent(nodeId)}`, {
      method: "DELETE",
    });
  };

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nodes.filter((n) => {
      if (!currentTab.categories.includes(n.category)) return false;
      if (!q) return true;
      return (
        n.lemma.toLowerCase().includes(q) ||
        n.node_id.toLowerCase().includes(q) ||
        JSON.stringify(n.metadata).toLowerCase().includes(q)
      );
    });
  }, [nodes, currentTab, search]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
          Lexicon
        </h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          {lexiconPageBlurb()}{" "}
          <Link
            href="/config"
            data-lexicon-config-handoff
            className="text-zinc-200 underline underline-offset-2 hover:text-white"
          >
            Open Grammar
          </Link>
        </p>
      </div>


      {/* Tabbed Separation: Grammar Rules vs Lexical Categories */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="border-b border-zinc-800 bg-black px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter words or #tags..."
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-white focus:outline-none"
            />
          </div>
        </div>

        {/* Metrics legend */}
        <div className="px-5 py-2 border-b border-zinc-900 bg-zinc-950 flex items-center justify-between text-[11px] font-mono text-zinc-500">
          <span>{filteredNodes.length} items</span>
          <span className="inline-flex items-center gap-1">
            S / D WEIGHTS &amp; ERRORS
            <InfoTooltip text="S = Static manual weight (0–100), D = Dynamic adaptive priority (5–100), err = errors out of total tracked attempts." />
          </span>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center text-zinc-400 gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-white" /> Loading lexicon...
          </div>
        ) : (
          <div className="divide-y divide-zinc-900">
            {filteredNodes.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                No entries match your filter in {currentTab.label}.
              </div>
            ) : (
              filteredNodes.map((node) => (
                <div
                  key={node.node_id}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    node.config.enabled ? "bg-black" : "bg-zinc-950 opacity-45"
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        type="checkbox"
                        checked={node.config.enabled}
                        onChange={() => toggleNode(node)}
                        className="h-4 w-4 rounded border-zinc-600 bg-black accent-white cursor-pointer"
                      />
                      <span className="font-medium text-sm text-white">{node.lemma}</span>
                      {typeof node.metadata.subtype === "string" && (
                        <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-[11px] font-mono">
                          {node.metadata.subtype}
                        </span>
                      )}
                      {typeof node.metadata.gender === "string" && (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px] font-mono">
                          {node.metadata.gender}/{String(node.metadata.number ?? "sg")}
                        </span>
                      )}
                      {Boolean(node.metadata.elision) && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-500/40 text-[11px] font-mono">
                          elides
                        </span>
                      )}
                    </div>

                    <div className="pl-6 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                      {typeof node.metadata.gloss === "string" && <span>{node.metadata.gloss}</span>}
                      {typeof node.metadata.description === "string" && (
                        <span>{node.metadata.description}</span>
                      )}
                      {typeof node.metadata.function_role === "string" && (
                        <span>{node.metadata.function_role}</span>
                      )}
                      {Array.isArray(node.metadata.valency) &&
                        (node.metadata.valency as string[]).map((v) => (
                          <span
                            key={v}
                            className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 text-[10px]"
                          >
                            {VALENCY_SHORT_MAP.get(v) ?? v}
                          </span>
                        ))}
                      {node.category === "verb" && (
                        <>
                          {typeof node.metadata.aux_intransitive === "string" && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 font-mono text-[10px]">
                              aux: {node.metadata.aux_intransitive}
                              {typeof node.metadata.aux_transitive === "string" &&
                              node.metadata.aux_transitive !== node.metadata.aux_intransitive
                                ? ` / ${node.metadata.aux_transitive}`
                                : ""}
                            </span>
                          )}
                          {!node.metadata.aux_intransitive &&
                            typeof node.metadata.aux_transitive === "string" && (
                              <span className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 font-mono text-[10px]">
                                aux: {node.metadata.aux_transitive}
                              </span>
                            )}
                        </>
                      )}
                      {Array.isArray(node.metadata.prepositions) &&
                        (node.metadata.prepositions as string[]).map((p) => (
                          <span
                            key={p}
                            className="px-1.5 py-0.5 rounded bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 font-mono text-[10px]"
                          >
                            +{p}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.semantic_tags) &&
                        (node.metadata.semantic_tags as string[]).map((t) => (
                          <span
                            key={t}
                            className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-[10px]"
                          >
                            {getSemanticTagTitle(t)}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.required_object_tags) &&
                        (node.metadata.required_object_tags as string[]).map((t) => (
                          <span
                            key={`obj-${t}`}
                            className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-[10px]"
                          >
                            <span className="text-zinc-500 mr-1">object:</span>
                            {getSemanticTagTitle(t)}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.required_location_tags) &&
                        (node.metadata.required_location_tags as string[]).map((t) => (
                          <span
                            key={`loc-${t}`}
                            className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 text-[10px]"
                          >
                            <span className="text-zinc-500 mr-1">pairs with:</span>
                            {getSemanticTagTitle(t)}
                          </span>
                        ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 pl-6 sm:pl-0">
                    <div className="text-right font-mono text-[11px] text-zinc-400">
                      <div>
                        S:{Math.round(node.config.static_weight)} | D:{node.config.dynamic_weight.toFixed(0)}
                      </div>
                      <div className="text-zinc-500">
                        {node.stats.errors}/{node.stats.attempts} err
                      </div>
                    </div>

                    {canDeleteVocabulary &&
                      ["verb", "noun", "adjective", "adverb", "preposition"].includes(node.category) && (
                      <button
                        type="button"
                        onClick={() => removeNode(node.node_id)}
                        title="Delete entry"
                        className="p-1.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
