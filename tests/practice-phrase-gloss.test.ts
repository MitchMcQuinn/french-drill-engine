import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  annotatePhraseGlosses,
  buildPhraseGlossTargets,
  practiceNodeGloss,
} from "@/lib/practice-phrase-gloss";
import type { RollResult } from "@/lib/types";

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function monterCartonsRoll(overrides: Partial<RollResult> = {}): RollResult {
  return {
    roll_id: "test-phrase-gloss",
    mode_used: "static",
    clause_form: node("clause_declarative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_standard_transitive"),
    verb: node("verb_monter"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_cartons"),
    determiner_mode: "definite",
    determiner_surface: "les",
    complement_phrase: "les cartons",
    modifier_adverb: node("adv_immediatement"),
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["les"],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: [],
    stage_audits: [],
    ...overrides,
  };
}

describe("practice phrase gloss targets", () => {
  it("reads lexicon glosses for nouns, adverbs, and adjectives", () => {
    expect(practiceNodeGloss(node("noun_cartons"))).toMatch(/cardboard boxes/i);
    expect(practiceNodeGloss(node("adv_immediatement"))).toMatch(/immediately/i);
    expect(practiceNodeGloss(node("adj_lourd"))).toMatch(/heavy/i);
  });

  it("builds targets from the rolled noun and adverb", () => {
    const targets = buildPhraseGlossTargets(monterCartonsRoll());
    expect(targets.map((t) => t.category).sort()).toEqual(["adverb", "noun"]);
    expect(targets.find((t) => t.category === "noun")?.surfaces).toEqual(
      expect.arrayContaining(["cartons"])
    );
    expect(targets.find((t) => t.category === "adverb")?.gloss).toMatch(/immediately/i);
  });

  it("includes adjective agreement forms when an adjective is rolled", () => {
    const targets = buildPhraseGlossTargets(
      monterCartonsRoll({
        modifier_adjective: node("adj_lourd"),
        modifier_adverb: null,
      })
    );
    const adj = targets.find((t) => t.category === "adjective");
    expect(adj?.gloss).toMatch(/heavy/i);
    expect(adj?.surfaces).toEqual(
      expect.arrayContaining(["lourd", "lourde", "lourds", "lourdes"])
    );
  });
});

describe("annotatePhraseGlosses", () => {
  it("marks noun and adverb surfaces inside a cloze phrase", () => {
    const targets = buildPhraseGlossTargets(monterCartonsRoll());
    const segments = annotatePhraseGlosses(
      "Claire et Sophie _______ les cartons immédiatement.",
      targets
    );
    const glosses = segments.filter((s) => s.kind === "gloss");
    expect(glosses.map((g) => (g.kind === "gloss" ? g.text : ""))).toEqual([
      "cartons",
      "immédiatement",
    ]);
    expect(glosses.map((g) => (g.kind === "gloss" ? g.gloss : ""))).toEqual([
      expect.stringMatching(/cardboard boxes/i),
      expect.stringMatching(/immediately/i),
    ]);
    expect(segments.map((s) => s.text).join("")).toBe(
      "Claire et Sophie _______ les cartons immédiatement."
    );
  });

  it("matches multi-word adverb lemmas such as hier soir", () => {
    const targets = buildPhraseGlossTargets(
      monterCartonsRoll({
        modifier_adverb: node("adv_hier"),
        complement_noun: null,
      })
    );
    const segments = annotatePhraseGlosses("Ils _______ hier soir.", targets);
    const gloss = segments.find((s) => s.kind === "gloss");
    expect(gloss).toMatchObject({
      kind: "gloss",
      text: "hier soir",
      gloss: expect.stringMatching(/last night/i),
    });
  });

  it("matches feminine adjective agreement forms", () => {
    const targets = buildPhraseGlossTargets(
      monterCartonsRoll({
        complement_noun: node("noun_valise"),
        determiner_surface: "la",
        complement_phrase: "la valise",
        modifier_adjective: node("adj_nouveau"),
        modifier_adverb: null,
      })
    );
    const segments = annotatePhraseGlosses("Marie _______ la nouvelle valise.", targets);
    const glossTexts = segments.filter((s) => s.kind === "gloss").map((s) => s.text);
    expect(glossTexts).toEqual(expect.arrayContaining(["nouvelle", "valise"]));
  });

  it("leaves unmatched text alone", () => {
    const segments = annotatePhraseGlosses("Bonjour.", []);
    expect(segments).toEqual([{ kind: "text", text: "Bonjour." }]);
  });
});
