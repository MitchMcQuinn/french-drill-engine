"use client";

import React, { useEffect, useState } from "react";
import { Check, Loader2, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import type { AutoTagOutput } from "@/lib/types";
import { InfoTooltip } from "@/components/InfoTooltip";
import { addVocabularyPageBlurb } from "@/lib/config-ux";
import { getSemanticTagTitle, SEMANTIC_TAG_OPTIONS } from "@/lib/semantic-tags";

const VALENCY_OPTIONS = [
  {
    code: "intransitive_motion" as const,
    label: "Intransitive (motion / state)",
    tip: "No direct object (e.g. mourir, arriver, descendre de l'escalier).",
  },
  {
    code: "transitive_direct" as const,
    label: "Transitive (direct object)",
    tip: "Takes a direct object without a preposition (e.g. acheter une tarte, descendre les valises).",
  },
  {
    code: "transitive_indirect" as const,
    label: "Transitive (indirect)",
    tip: "Takes an indirect object introduced by a preposition (à / de).",
  },
  {
    code: "reflexive" as const,
    label: "Reflexive (se / s')",
    tip: "Pronominal verb conjugated with se and auxiliary être (e.g. se souvenir de).",
  },
  {
    code: "impersonal" as const,
    label: "Impersonal (il)",
    tip: "Can be used with dummy subject il (e.g. il arrive, il reste).",
  },
];

const PREPOSITION_OPTIONS = ["à", "de", "dans", "sur", "par", "vers", "chez"];

export function AddVocabularyPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [rawWord, setRawWord] = useState("");
  const [categoryHint, setCategoryHint] = useState<string>("");
  const [tagging, setTagging] = useState(false);
  const [taggedDraft, setTaggedDraft] = useState<AutoTagOutput | null>(null);
  const [tagProvider, setTagProvider] = useState<"gemini" | "fallback" | null>(null);
  const [savingWord, setSavingWord] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: string }) => {
        if (me.role === "super_admin") {
          setAllowed(true);
          return;
        }
        window.location.replace("/lexicon");
      })
      .catch(() => window.location.replace("/lexicon"));
  }, []);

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
        const valency = taggedDraft.valency ?? [];
        const isPureIntransitive =
          valency.includes("intransitive_motion") &&
          !valency.includes("transitive_direct") &&
          !valency.includes("reflexive");

        metadata = {
          ...metadata,
          valency: valency.length > 0 ? valency : ["transitive_direct"],
          aux_intransitive:
            taggedDraft.aux_intransitive ??
            (valency.includes("intransitive_motion") ? "être" : undefined),
          aux_transitive:
            taggedDraft.aux_transitive ??
            (valency.includes("transitive_direct") ? "avoir" : undefined),
          aux_reflexive: valency.includes("reflexive") ? "être" : undefined,
          past_participle: taggedDraft.past_participle ?? "",
          prepositions: taggedDraft.prepositions ?? [],
          required_object_tags: isPureIntransitive
            ? []
            : taggedDraft.required_object_tags ?? [],
          required_location_tags:
            taggedDraft.required_location_tags && taggedDraft.required_location_tags.length > 0
              ? taggedDraft.required_location_tags
              : valency.includes("intransitive_motion")
              ? ["#location"]
              : [],
          forbids_partitive_object: taggedDraft.forbids_partitive_object ?? false,
        };
      } else if (taggedDraft.category === "noun") {
        metadata = {
          ...metadata,
          gender: taggedDraft.gender ?? "M",
          number: taggedDraft.number ?? "sg",
          plural_form: taggedDraft.plural_form ?? `${taggedDraft.lemma}s`,
          semantic_tags: taggedDraft.semantic_tags ?? [],
          countability: taggedDraft.countability ?? "countable",
          partitive_ok: taggedDraft.partitive_ok ?? false,
          locative_ok: taggedDraft.locative_ok ?? true,
          locative_prepositions: taggedDraft.locative_prepositions ?? [],
          preferred_locative_prep: taggedDraft.preferred_locative_prep ?? undefined,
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

      setTaggedDraft(null);
      setRawWord("");
      setBanner(`Added "${data.node.lemma}" to the lexicon.`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to save node.");
    } finally {
      setSavingWord(false);
    }
  };

  if (!allowed) {
    return (
      <div className="p-10 flex items-center justify-center text-zinc-400 gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin text-white" /> Checking access...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
          Add Custom Vocabulary
        </h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          {addVocabularyPageBlurb()}{" "}
          <Link
            href="/lexicon"
            className="text-zinc-200 underline underline-offset-2 hover:text-white"
          >
            Open Lexicon
          </Link>
        </p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-md bg-white text-black flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <span>Add Custom Vocabulary</span>
                <InfoTooltip text="Enter any French word (optionally with an article like 'la cuisinière' or reflexive pronoun like 's'éloigner'). The auto-tagger fills in gender, elision, valency, prepositions, and semantic tags for you to review before saving." />
              </h2>
              <p className="text-xs text-zinc-400">
                Type a French word or phrase to infer its grammatical metadata automatically.
              </p>
            </div>
          </div>
          {banner && (
            <span className="text-xs font-mono px-3 py-1 rounded bg-emerald-950/50 text-emerald-300 border border-emerald-500/40">
              {banner}
            </span>
          )}
        </div>

        <form onSubmit={runAutoTagger} className="grid gap-2.5 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <label className="flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
              <span>French Word</span>
              <InfoTooltip text="Include an article (le/la/l'/les) for nouns to help disambiguate gender, or 'se / s'' for reflexive verbs." />
            </label>
            <input
              type="text"
              value={rawWord}
              onChange={(e) => setRawWord(e.target.value)}
              placeholder="Ex: la cuisinière, s'éloigner, le colis, rapidement..."
              className="w-full rounded-lg border border-zinc-700 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
              <span>Category Hint</span>
              <InfoTooltip text="Leave on 'Auto-detect' in most cases, or pick a specific part of speech if a word can act as multiple categories." />
            </label>
            <select
              value={categoryHint}
              onChange={(e) => setCategoryHint(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-2.5 text-sm text-white focus:border-white focus:outline-none"
            >
              <option value="">Auto-detect</option>
              <option value="verb">Verb</option>
              <option value="noun">Noun</option>
              <option value="adjective">Adjective</option>
              <option value="adverb">Adverb</option>
              <option value="preposition">Preposition</option>
            </select>
          </div>

          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={tagging || !rawWord.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-white text-black text-sm font-semibold hover:bg-zinc-200 disabled:opacity-40 transition-colors cursor-pointer"
            >
              {tagging ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Auto-Tag
            </button>
          </div>
        </form>

        {taggedDraft && (
          <div className="rounded-lg border border-zinc-700 bg-black p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-white">
                  Draft Metadata ({tagProvider === "gemini" ? "Gemini" : "Fallback"})
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-200">
                  {taggedDraft.category}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaggedDraft(null)}
                  className="px-3 py-1.5 rounded text-xs font-medium text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingWord}
                  onClick={saveTaggedDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-white text-black text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50 cursor-pointer"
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
                <label className="flex items-center gap-1 text-zinc-400 font-medium mb-1">
                  <span>Lemma</span>
                  <InfoTooltip text="Base dictionary form without articles (e.g., 'cuisinière' instead of 'la cuisinière')." />
                </label>
                <input
                  value={taggedDraft.lemma}
                  onChange={(e) => setTaggedDraft({ ...taggedDraft, lemma: e.target.value })}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-white focus:border-white focus:outline-none"
                />
              </div>

              <div>
                <label className="flex items-center gap-1 text-zinc-400 font-medium mb-1">
                  <span>Gloss</span>
                  <InfoTooltip text="Short English meaning or usage note displayed in the lexicon list." />
                </label>
                <input
                  value={taggedDraft.gloss}
                  onChange={(e) => setTaggedDraft({ ...taggedDraft, gloss: e.target.value })}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-white focus:border-white focus:outline-none"
                />
              </div>

              <div>
                <label className="flex items-center gap-1 text-zinc-400 font-medium mb-1">
                  <span>Elision</span>
                  <InfoTooltip text="Set to 'Elides' if the word starts with a vowel or silent h (h muet), triggering l', d', s', or n'." />
                </label>
                <select
                  value={taggedDraft.elision ? "true" : "false"}
                  onChange={(e) =>
                    setTaggedDraft({ ...taggedDraft, elision: e.target.value === "true" })
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-white focus:border-white focus:outline-none"
                >
                  <option value="false">No elision</option>
                  <option value="true">Elides (l&apos; / d&apos; / s&apos;)</option>
                </select>
              </div>

              {taggedDraft.category === "noun" ? (
                <div>
                  <label className="flex items-center gap-1 text-zinc-400 font-medium mb-1">
                    <span>Gender / Number</span>
                    <InfoTooltip text="Determines article forms (le/la/les, du/de la/des) and past participle agreement (-e, -s, -es)." />
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={taggedDraft.gender ?? "M"}
                      onChange={(e) =>
                        setTaggedDraft({ ...taggedDraft, gender: e.target.value as "M" | "F" })
                      }
                      className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-white"
                    >
                      <option value="M">Masc (M)</option>
                      <option value="F">Fem (F)</option>
                    </select>
                    <select
                      value={taggedDraft.number ?? "sg"}
                      onChange={(e) =>
                        setTaggedDraft({ ...taggedDraft, number: e.target.value as "sg" | "pl" })
                      }
                      className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-white"
                    >
                      <option value="sg">Sg</option>
                      <option value="pl">Pl</option>
                    </select>
                  </div>
                </div>
              ) : taggedDraft.category === "verb" ? (
                <div>
                  <label className="flex items-center gap-1 text-zinc-400 font-medium mb-1">
                    <span>Past Participle</span>
                    <InfoTooltip text="Masculine singular past participle stem used in compound tenses (e.g., descendu, ouvert, souvenu)." />
                  </label>
                  <input
                    value={taggedDraft.past_participle ?? ""}
                    onChange={(e) =>
                      setTaggedDraft({ ...taggedDraft, past_participle: e.target.value })
                    }
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-white focus:border-white focus:outline-none"
                  />
                </div>
              ) : null}

              {taggedDraft.category === "verb" && (
                <>
                  <div className="sm:col-span-2 md:col-span-4 space-y-2 pt-1">
                    <label className="flex items-center gap-1 text-zinc-400 font-medium">
                      <span>Verb Valency</span>
                      <InfoTooltip text="Select how this verb can be used. Checking both Intransitive and Transitive marks it as a labile verb (switching between être and avoir)." />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {VALENCY_OPTIONS.map((v) => {
                        const active = (taggedDraft.valency ?? []).includes(v.code);
                        return (
                          <button
                            key={v.code}
                            type="button"
                            title={v.tip}
                            onClick={() => {
                              const current = taggedDraft.valency ?? [];
                              const next = active
                                ? current.filter((c) => c !== v.code)
                                : [...current, v.code];
                              setTaggedDraft({
                                ...taggedDraft,
                                valency: next,
                                aux_intransitive: next.includes("intransitive_motion")
                                  ? taggedDraft.aux_intransitive ?? "être"
                                  : taggedDraft.aux_intransitive,
                                aux_transitive: next.includes("transitive_direct")
                                  ? taggedDraft.aux_transitive ?? "avoir"
                                  : taggedDraft.aux_transitive,
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? "border-white bg-white text-black"
                                : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-white"
                            }`}
                          >
                            {v.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="sm:col-span-2 space-y-2">
                    <label className="flex items-center gap-1 text-zinc-400 font-medium">
                      <span>Auxiliary Selection</span>
                      <InfoTooltip text="Choose the compound-tense auxiliary (être or avoir) for this verb's active usage(s)." />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(taggedDraft.valency ?? []).includes("intransitive_motion") && (
                        <div className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
                          <span className="text-zinc-400">Intransitive:</span>
                          <select
                            value={taggedDraft.aux_intransitive ?? "être"}
                            onChange={(e) =>
                              setTaggedDraft({
                                ...taggedDraft,
                                aux_intransitive: e.target.value as "être" | "avoir",
                              })
                            }
                            className="bg-black text-white border border-zinc-700 rounded px-1.5 py-0.5 text-xs"
                          >
                            <option value="être">être</option>
                            <option value="avoir">avoir</option>
                          </select>
                        </div>
                      )}
                      {(taggedDraft.valency ?? []).includes("transitive_direct") && (
                        <div className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
                          <span className="text-zinc-400">Transitive:</span>
                          <select
                            value={taggedDraft.aux_transitive ?? "avoir"}
                            onChange={(e) =>
                              setTaggedDraft({
                                ...taggedDraft,
                                aux_transitive: e.target.value as "avoir" | "être",
                              })
                            }
                            className="bg-black text-white border border-zinc-700 rounded px-1.5 py-0.5 text-xs"
                          >
                            <option value="avoir">avoir</option>
                            <option value="être">être</option>
                          </select>
                        </div>
                      )}
                      {(taggedDraft.valency ?? []).includes("reflexive") && (
                        <div className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
                          <span className="text-zinc-400">Reflexive:</span>
                          <span className="font-mono text-white">être</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-2 space-y-2">
                    <label className="flex items-center gap-1 text-zinc-400 font-medium">
                      <span>Compatible Prepositions</span>
                      <InfoTooltip text="Prepositions that commonly link this verb to a location or indirect complement (used to choose y vs en)." />
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(
                        new Set([...PREPOSITION_OPTIONS, ...(taggedDraft.prepositions ?? [])])
                      ).map((prep) => {
                        const active = (taggedDraft.prepositions ?? []).includes(prep);
                        return (
                          <button
                            key={prep}
                            type="button"
                            onClick={() => {
                              const current = taggedDraft.prepositions ?? [];
                              const next = active
                                ? current.filter((p) => p !== prep)
                                : [...current, prep];
                              setTaggedDraft({ ...taggedDraft, prepositions: next });
                            }}
                            className={`px-2.5 py-1 rounded border font-mono text-xs transition-colors cursor-pointer ${
                              active
                                ? "border-amber-400 bg-amber-950/50 text-amber-200"
                                : "border-zinc-800 bg-zinc-950 text-zinc-500 hover:border-zinc-600 hover:text-zinc-200"
                            }`}
                          >
                            +{prep}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="sm:col-span-2 md:col-span-4 space-y-2 pt-1">
                {(() => {
                  const valency = taggedDraft.valency ?? [];
                  const isPureIntransitiveVerb =
                    taggedDraft.category === "verb" &&
                    valency.includes("intransitive_motion") &&
                    !valency.includes("transitive_direct") &&
                    !valency.includes("reflexive");

                  const selectedTags =
                    taggedDraft.category === "verb"
                      ? isPureIntransitiveVerb
                        ? taggedDraft.required_location_tags
                        : taggedDraft.required_object_tags
                      : taggedDraft.semantic_tags;

                  const knownSet = new Set(SEMANTIC_TAG_OPTIONS.map((o) => o.tag));
                  const extraTags = selectedTags.filter((t) => !knownSet.has(t));

                  const allOptions = [
                    ...SEMANTIC_TAG_OPTIONS,
                    ...extraTags.map((tag) => ({
                      tag,
                      title: getSemanticTagTitle(tag),
                      description: "Custom tag suggested by auto-tagger.",
                      example: tag,
                    })),
                  ];

                  const toggleTag = (tag: string) => {
                    const next = selectedTags.includes(tag)
                      ? selectedTags.filter((t) => t !== tag)
                      : [...selectedTags, tag];
                    if (taggedDraft.category === "verb") {
                      if (isPureIntransitiveVerb) {
                        setTaggedDraft({ ...taggedDraft, required_location_tags: next });
                      } else {
                        setTaggedDraft({ ...taggedDraft, required_object_tags: next });
                      }
                    } else {
                      setTaggedDraft({ ...taggedDraft, semantic_tags: next });
                    }
                  };

                  return (
                    <>
                      <div className="space-y-1">
                        <label className="flex items-center gap-1 text-zinc-400 font-medium">
                          <span>
                            {taggedDraft.category === "verb"
                              ? isPureIntransitiveVerb
                                ? "Paired Location / Context Nouns"
                                : "Paired Object / Complement Nouns"
                              : "Word Categories"}
                          </span>
                          <InfoTooltip
                            text={
                              isPureIntransitiveVerb
                                ? "These categories describe the nouns that can appear in a prepositional phrase with this verb — not the verb itself."
                                : taggedDraft.category === "verb"
                                ? "These categories describe the nouns that can serve as this verb's object/complement so every generated sentence makes logical sense."
                                : "Categories describing what kind of noun this is, used to match it only with compatible verbs."
                            }
                          />
                        </label>
                        {taggedDraft.category === "verb" && (
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            {isPureIntransitiveVerb
                              ? `Choose which noun categories can pair with « ${taggedDraft.lemma} » in a sentence (e.g. « ${taggedDraft.lemma} à l'hôtel »). This tags compatible nouns, not the verb itself.`
                              : `Choose which noun categories can serve as the object/complement of « ${taggedDraft.lemma} » so generated sentences make logical sense.`}
                          </p>
                        )}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {allOptions.map((opt) => {
                          const checked = selectedTags.includes(opt.tag);
                          return (
                            <label
                              key={opt.tag}
                              className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                                checked
                                  ? "border-white bg-zinc-900"
                                  : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleTag(opt.tag)}
                                className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-600 bg-black accent-white shrink-0 cursor-pointer"
                              />
                              <div className="min-w-0 leading-snug">
                                <div className="font-semibold text-white">{opt.title}</div>
                                <div className="text-[11px] text-zinc-400 mt-0.5">
                                  {opt.description}
                                </div>
                                <div className="text-[11px] text-zinc-500 italic mt-0.5">
                                  Ex: {opt.example}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
