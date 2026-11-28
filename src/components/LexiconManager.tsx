"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { AutoTagOutput, NodeCategory, NodeRecord } from "@/lib/types";

interface TabDef {
  id: string;
  label: string;
  group: "Grammar" | "Lexicon";
  categories: NodeCategory[];
}

const TABS: TabDef[] = [
  { id: "clause_form", label: "Clause Forms", group: "Grammar", categories: ["clause_form"] },
  { id: "tense_mood", label: "Tenses & Moods", group: "Grammar", categories: ["tense_mood"] },
  { id: "pronoun", label: "Pronouns", group: "Grammar", categories: ["pronoun"] },
  { id: "preposition", label: "Prepositions", group: "Grammar", categories: ["preposition"] },
  { id: "verb", label: "Verbs", group: "Lexicon", categories: ["verb"] },
  { id: "noun", label: "Nouns", group: "Lexicon", categories: ["noun"] },
  {
    id: "modifiers",
    label: "Adj / Adv / Déterminants",
    group: "Lexicon",
    categories: ["adjective", "adverb", "determiner"],
  },
];

export function LexiconManager() {
  const [nodes, setNodes] = useState<NodeRecord[]>([]);
  const [activeTab, setActiveTab] = useState<string>("verb");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  // Auto-Tagger (Contract 1) state
  const [rawWord, setRawWord] = useState("");
  const [categoryHint, setCategoryHint] = useState<string>("");
  const [tagging, setTagging] = useState(false);
  const [taggedDraft, setTaggedDraft] = useState<AutoTagOutput | null>(null);
  const [tagProvider, setTagProvider] = useState<"gemini" | "fallback" | null>(null);
  const [savingWord, setSavingWord] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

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

  const runAutoTagger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawWord.trim() || tagging) return;
    setTagging(true);
    setBanner(null);

    try {
      const res = await fetch("/api/lexicon/autotag", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawWord: rawWord.trim(),
          categoryHint: categoryHint || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Auto-tagging failed");
      setTaggedDraft(data.tagged as AutoTagOutput);
      setTagProvider(data.llm_provider);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Auto-tagger error");
    } finally {
      setTagging(false);
    }
  };

  const saveTaggedDraft = async () => {
    if (!taggedDraft || savingWord) return;
    setSavingWord(true);
    setBanner(null);

    try {
      let metadata: Record<string, unknown> = {
        gloss: taggedDraft.gloss,
        elision: taggedDraft.elision,
      };

      if (taggedDraft.category === "verb") {
        metadata = {
          ...metadata,
          valency: taggedDraft.valency ?? ["transitive_direct"],
          aux_intransitive: taggedDraft.aux_intransitive ?? undefined,
          aux_transitive: taggedDraft.aux_transitive ?? "avoir",
          aux_reflexive: taggedDraft.valency?.includes("reflexive") ? "être" : undefined,
          past_participle: taggedDraft.past_participle ?? "",
          prepositions: taggedDraft.prepositions ?? [],
          required_object_tags: taggedDraft.required_object_tags ?? [],
          required_location_tags: taggedDraft.required_location_tags ?? [],
        };
      } else if (taggedDraft.category === "noun") {
        metadata = {
          ...metadata,
          gender: taggedDraft.gender ?? "M",
          number: taggedDraft.number ?? "sg",
          plural_form: taggedDraft.plural_form ?? `${taggedDraft.lemma}s`,
          semantic_tags: taggedDraft.semantic_tags ?? [],
        };
      } else {
        metadata = {
          ...metadata,
          semantic_tags: taggedDraft.semantic_tags ?? [],
          prepositions: taggedDraft.prepositions ?? [],
        };
      }

      const res = await fetch("/api/nodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: taggedDraft.category,
          lemma: taggedDraft.lemma,
          metadata,
          enabled: true,
          static_weight: 60,
          dynamic_weight: 50,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save word");

      setNodes((prev) => [data.node as NodeRecord, ...prev]);
      setTaggedDraft(null);
      setRawWord("");
      setBanner(`Added "${data.node.lemma}" (${data.node.node_id}) to the lexicon.`);
      const matchingTab = TABS.find((t) => t.categories.includes(data.node.category));
      if (matchingTab) setActiveTab(matchingTab.id);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to save node.");
    } finally {
      setSavingWord(false);
    }
  };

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
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Grammar &amp; Lexicon Manager
        </h1>
        <p className="text-sm text-slate-500">
          Manage clause transformations separately from lexical categories, and add custom French words via the Gemini Auto-Tagger.
        </p>
      </div>

      {/* Contract 1: Vocabulary Auto-Tagger Card */}
      <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Add Custom Vocabulary (LLM Contract 1: Auto-Tagger)
              </h2>
              <p className="text-xs text-slate-500">
                Type a raw French word (e.g. &quot;la cuisinière&quot;, &quot;s&apos;éloigner&quot;, &quot;le tiroir&quot;) to auto-infer gender, elision, valency, auxiliary &amp; semantic tags.
              </p>
            </div>
          </div>
          {banner && (
            <span className="text-xs font-medium px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {banner}
            </span>
          )}
        </div>

        <form onSubmit={runAutoTagger} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={rawWord}
            onChange={(e) => setRawWord(e.target.value)}
            placeholder="Ex: la cuisinière, s'éloigner, le colis, rapidement..."
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <select
            value={categoryHint}
            onChange={(e) => setCategoryHint(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700"
          >
            <option value="">Auto-detect category</option>
            <option value="verb">Verb</option>
            <option value="noun">Noun</option>
            <option value="adjective">Adjective</option>
            <option value="adverb">Adverb</option>
            <option value="preposition">Preposition</option>
          </select>
          <button
            type="submit"
            disabled={tagging || !rawWord.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            {tagging ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Auto-Tag
          </button>
        </form>

        {taggedDraft && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                  Auto-Tagged Draft ({tagProvider === "gemini" ? "Gemini" : "Fallback"})
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-xs font-mono">
                  {taggedDraft.category}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaggedDraft(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingWord}
                  onClick={saveTaggedDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingWord ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  Save to Lexicon
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 text-xs">
              <div>
                <label className="block text-slate-500 font-medium mb-1">Lemma</label>
                <input
                  value={taggedDraft.lemma}
                  onChange={(e) => setTaggedDraft({ ...taggedDraft, lemma: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-500 font-medium mb-1">Gloss</label>
                <input
                  value={taggedDraft.gloss}
                  onChange={(e) => setTaggedDraft({ ...taggedDraft, gloss: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-500 font-medium mb-1">Elision (vowel / h muet)</label>
                <select
                  value={taggedDraft.elision ? "true" : "false"}
                  onChange={(e) =>
                    setTaggedDraft({ ...taggedDraft, elision: e.target.value === "true" })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="false">No elision</option>
                  <option value="true">Elides (l&apos; / d&apos; / s&apos;)</option>
                </select>
              </div>

              {taggedDraft.category === "noun" ? (
                <div>
                  <label className="block text-slate-500 font-medium mb-1">Gender / Number</label>
                  <div className="flex gap-1.5">
                    <select
                      value={taggedDraft.gender ?? "M"}
                      onChange={(e) =>
                        setTaggedDraft({ ...taggedDraft, gender: e.target.value as "M" | "F" })
                      }
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="M">Masc (M)</option>
                      <option value="F">Fem (F)</option>
                    </select>
                    <select
                      value={taggedDraft.number ?? "sg"}
                      onChange={(e) =>
                        setTaggedDraft({ ...taggedDraft, number: e.target.value as "sg" | "pl" })
                      }
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                    >
                      <option value="sg">Sg</option>
                      <option value="pl">Pl</option>
                    </select>
                  </div>
                </div>
              ) : taggedDraft.category === "verb" ? (
                <div>
                  <label className="block text-slate-500 font-medium mb-1">Past Participle</label>
                  <input
                    value={taggedDraft.past_participle ?? ""}
                    onChange={(e) =>
                      setTaggedDraft({ ...taggedDraft, past_participle: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              ) : null}

              <div className="sm:col-span-2">
                <label className="block text-slate-500 font-medium mb-1">
                  {taggedDraft.category === "verb"
                    ? "Required Object Tags (comma separated)"
                    : "Semantic Tags (comma separated)"}
                </label>
                <input
                  value={(taggedDraft.category === "verb"
                    ? taggedDraft.required_object_tags
                    : taggedDraft.semantic_tags
                  ).join(", ")}
                  onChange={(e) => {
                    const tags = e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean);
                    if (taggedDraft.category === "verb") {
                      setTaggedDraft({ ...taggedDraft, required_object_tags: tags });
                    } else {
                      setTaggedDraft({ ...taggedDraft, semantic_tags: tags });
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                />
              </div>

              {taggedDraft.category === "verb" && (
                <div className="sm:col-span-2">
                  <label className="block text-slate-500 font-medium mb-1">
                    Valency &amp; Prepositions
                  </label>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(taggedDraft.valency ?? []).map((v) => (
                      <span
                        key={v}
                        className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono text-[11px]"
                      >
                        {v}
                      </span>
                    ))}
                    {(taggedDraft.prepositions ?? []).map((p) => (
                      <span
                        key={p}
                        className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[11px]"
                      >
                        prep:{p}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tabbed Separation: Grammar Rules vs Lexical Categories */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                <span className="opacity-60 mr-1 text-[10px] uppercase">{tab.group}:</span>
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter items or #tags..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center text-slate-500 gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading nodes...
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredNodes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No entries match your filter in {currentTab.label}.
              </div>
            ) : (
              filteredNodes.map((node) => (
                <div
                  key={node.node_id}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    node.config.enabled ? "bg-white" : "bg-slate-50 opacity-60"
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        type="checkbox"
                        checked={node.config.enabled}
                        onChange={() => toggleNode(node)}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 cursor-pointer"
                      />
                      <span className="font-semibold text-sm text-slate-900">{node.lemma}</span>
                      <span className="font-mono text-[11px] text-slate-400">{node.node_id}</span>
                      {typeof node.metadata.subtype === "string" && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-medium">
                          {node.metadata.subtype}
                        </span>
                      )}
                      {typeof node.metadata.gender === "string" && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono">
                          {node.metadata.gender}/{String(node.metadata.number ?? "sg")}
                        </span>
                      )}
                      {Boolean(node.metadata.elision) && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px]">
                          elides
                        </span>
                      )}
                    </div>

                    <div className="pl-6 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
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
                            className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]"
                          >
                            {v}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.prepositions) &&
                        (node.metadata.prepositions as string[]).map((p) => (
                          <span
                            key={p}
                            className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono text-[10px]"
                          >
                            +{p}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.semantic_tags) &&
                        (node.metadata.semantic_tags as string[]).map((t) => (
                          <span
                            key={t}
                            className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[10px]"
                          >
                            {t}
                          </span>
                        ))}
                      {Array.isArray(node.metadata.required_object_tags) &&
                        (node.metadata.required_object_tags as string[]).map((t) => (
                          <span
                            key={t}
                            className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[10px]"
                          >
                            obj:{t}
                          </span>
                        ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 pl-6 sm:pl-0">
                    <div className="text-right font-mono text-[11px] text-slate-500">
                      <div>
                        S:{Math.round(node.config.static_weight)} | D:{node.config.dynamic_weight.toFixed(0)}
                      </div>
                      <div>
                        {node.stats.errors}/{node.stats.attempts} err
                      </div>
                    </div>

                    {["verb", "noun", "adjective", "adverb", "preposition"].includes(node.category) && (
                      <button
                        type="button"
                        onClick={() => removeNode(node.node_id)}
                        title="Delete node"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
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
