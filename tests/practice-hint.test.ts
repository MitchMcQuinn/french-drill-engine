import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { getMechanicInfo } from "@/lib/mechanics";
import {
  breakdownMechanicLabel,
  buildPracticeHint,
  grammarBreakdownFacts,
  hintAuxiliaryLabel,
  hintFrameLabel,
  hintLeaksEnYEtre,
  hintMechanicLabel,
  leaksTargetCliticDump,
  practiceHintLearnerText,
  softenContextHint,
} from "@/lib/practice-hint";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");
const HINT_SRC = path.resolve(process.cwd(), "src/lib/practice-hint.ts");

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-11-28T00:00:00.000Z",
};

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`Missing seed node ${id}`);
  return found;
}

function makeSeededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function expectHintDoesNotLeak(hint: ReturnType<typeof buildPracticeHint>) {
  const text = practiceHintLearnerText(hint);
  expect(hintLeaksEnYEtre(text)).toBe(false);
  expect(text).not.toMatch(/(?<!\p{L})(en|y|être|etre)(?!\p{L})/iu);
}

/** Novice-test screenshot: Hint TARGET CLITICS row printed *en*. */
function screenshotRoll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-hint-leaks-en",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_transitive"),
    verb: node("verb_descendre"),
    locked_auxiliary: "avoir",
    locked_preposition: null,
    complement_noun: node("noun_poubelles"),
    determiner_mode: "indefinite_partitive",
    determiner_surface: "des",
    complement_phrase: "des poubelles",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_les_voyageuses"),
    active_mechanics: ["aux_eviction", "en_no_agreement", "prep_pronoun_mismatch", "negation_framing"],
    stage_audits: [
      {
        stage: 4,
        name: "Complement, Article & Modifiers",
        selected_node_id: "noun_poubelles",
        selected_label: "des poubelles (partitive → en | clitics: en)",
        candidate_count: 10,
        pruned_reasons: [],
        effective_probability: 12.7,
      },
    ],
    ...overrides,
  };
}

/** Novice-test-2 drill 2: Auxiliary être + de + place → en. */
function drill2Roll(overrides?: Partial<RollResult>): RollResult {
  return {
    roll_id: "test-hint-drill2-sortir",
    mode_used: "dynamic",
    clause_form: node("clause_negative"),
    tense_mood: node("tense_passe_compose"),
    syntactic_frame: node("frame_labile_intransitive"),
    verb: node("verb_sortir"),
    locked_auxiliary: "être",
    locked_preposition: "de",
    complement_noun: node("noun_escalier"),
    determiner_mode: "definite",
    determiner_surface: "l'",
    complement_phrase: "de l'escalier",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: ["en"],
    subject: node("subj_claire_et_sophie"),
    active_mechanics: [
      "aux_eviction",
      "fem_plural_agreement",
      "prep_pronoun_mismatch",
      "negation_framing",
      "elision_liaison",
    ],
    stage_audits: [],
    ...overrides,
  };
}

/** Novice-test-2 mobile drill: à la gare → y, Auxiliary être. */
function arriverGareRoll(): RollResult {
  return drill2Roll({
    roll_id: "test-hint-arriver-gare",
    syntactic_frame: node("frame_standard_intransitive"),
    verb: node("verb_arriver"),
    locked_preposition: "à",
    complement_noun: node("noun_gare"),
    complement_phrase: "à la gare",
    target_clitics: ["y"],
    subject: node("subj_les_etudiants"),
    active_mechanics: ["fem_plural_agreement", "prep_pronoun_mismatch", "negation_framing"],
  });
}

const SCREENSHOT_CUE =
  "Pay attention to auxiliary choice with transitive 'descendre' and the agreement rule when using the clitic 'en'.";

const DRILL2_CUE = "intransitive source prepositional phrase → en";

describe("hintMechanicLabel", () => {
  it("names the screenshot drill as partitive without printing en", () => {
    const label = hintMechanicLabel(screenshotRoll());
    expect(label).toBe("partitive → quantity pronoun");
    expect(hintLeaksEnYEtre(label)).toBe(false);
  });

  it("names indefinite un/une without dumping this drill's clitic list", () => {
    const label = hintMechanicLabel(
      screenshotRoll({
        determiner_mode: "indefinite",
        determiner_surface: "un",
        complement_noun: node("noun_dictionnaire"),
        complement_phrase: "un dictionnaire",
      })
    );
    expect(label).toBe("indefinite un/une → quantity pronoun");
    expect(hintLeaksEnYEtre(label)).toBe(false);
  });

  it("does not print le/la/les for a definite COD", () => {
    const label = hintMechanicLabel(
      screenshotRoll({
        determiner_mode: "definite",
        determiner_surface: "les",
        complement_phrase: "les poubelles",
        target_clitics: ["les"],
      })
    );
    expect(label).toBe("definite COD → preceding object pronoun");
    expect(label).not.toMatch(/\b(le|la|les)\b/i);
  });

  it("names à + person as an indirect object, not a location", () => {
    const roll = screenshotRoll({
      syntactic_frame: node("frame_standard_indirect"),
      verb: node("verb_telephoner"),
      locked_auxiliary: "avoir",
      locked_preposition: "à",
      complement_noun: node("noun_julien"),
      determiner_mode: "none",
      determiner_surface: null,
      complement_phrase: "à Julien",
      target_clitics: ["lui"],
      active_mechanics: ["prep_pronoun_mismatch"],
    });
    expect(hintMechanicLabel(roll)).toBe("à + person → indirect object pronoun");
    expect(hintMechanicLabel(roll)).not.toMatch(/\b(lui|leur|y)\b/i);
    expect(breakdownMechanicLabel(roll)).toBe("à + person → lui/leur");
  });

  it("names locative à/dans/sur without printing y", () => {
    const label = hintMechanicLabel(
      screenshotRoll({
        syntactic_frame: node("frame_standard_intransitive"),
        verb: node("verb_arriver"),
        locked_auxiliary: "être",
        locked_preposition: "dans",
        complement_noun: node("noun_hotel"),
        determiner_mode: "definite",
        complement_phrase: "dans l'hôtel",
        target_clitics: ["y"],
      })
    );
    expect(label).toBe("à/dans/sur + place → location pronoun");
    expect(hintLeaksEnYEtre(label)).toBe(false);
  });

  it("names de + place without printing en (novice-test-2 drill 2)", () => {
    const label = hintMechanicLabel(drill2Roll());
    expect(label).toBe("de + place → source locative pronoun");
    expect(hintLeaksEnYEtre(label)).toBe(false);
    expect(breakdownMechanicLabel(drill2Roll())).toBe("de + place → en");
  });
});

describe("hintAuxiliaryLabel / hintFrameLabel", () => {
  it("teaches intransitive agreement without printing être", () => {
    const aux = hintAuxiliaryLabel(drill2Roll());
    const frame = hintFrameLabel(drill2Roll().syntactic_frame.lemma);
    expect(aux).toMatch(/intransitive motion/i);
    expect(aux).toMatch(/subject/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);
    expect(aux).not.toMatch(/\bavoir\b/i);
    expect(frame).toBe("Labile-Intransitive");
    expect(hintLeaksEnYEtre(frame)).toBe(false);
  });

  it("teaches transitive agreement without printing avoir", () => {
    const aux = hintAuxiliaryLabel(screenshotRoll());
    const frame = hintFrameLabel(screenshotRoll().syntactic_frame.lemma);
    expect(aux).toMatch(/transitive/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);
    expect(aux).not.toMatch(/\bavoir\b/i);
    expect(frame).toBe("Labile-Transitive");
  });

  it("teaches futur proche as aller + infinitive without dumping va/vais", () => {
    const aux = hintAuxiliaryLabel(
      screenshotRoll({ tense_mood: node("tense_futur_proche") })
    );
    expect(aux).toMatch(/aller/i);
    expect(aux).toMatch(/infinitive/i);
    expect(aux).not.toMatch(/\b(vais|vas|va|allons|allez|vont)\b/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);
  });

  it("teaches présent as conjugate-for-subject without dumping descend/parle", () => {
    const aux = hintAuxiliaryLabel(
      screenshotRoll({ tense_mood: node("tense_indicatif_present") })
    );
    expect(aux).toMatch(/present/i);
    expect(aux).toMatch(/conjugate/i);
    expect(aux).not.toMatch(/\b(descend|descends|parle|parles)\b/i);
    expect(aux).not.toMatch(/past participle/i);
    expect(hintLeaksEnYEtre(aux)).toBe(false);
  });
});

describe("softenContextHint (screenshot leak)", () => {
  it("strips the clitic 'en' answer while keeping the rest of the cue", () => {
    const softened = softenContextHint(SCREENSHOT_CUE, ["en"]);
    expect(leaksTargetCliticDump(SCREENSHOT_CUE, ["en"])).toBe(true);
    expect(leaksTargetCliticDump(softened, ["en"])).toBe(false);
    expect(hintLeaksEnYEtre(softened)).toBe(false);
    expect(softened.toLowerCase()).not.toMatch(/clitic\s+['"]?en['"]?/);
    expect(softened).toMatch(/auxiliary choice/i);
    expect(softened).toMatch(/object pronoun/i);
  });

  it("rewrites a partitive → en mechanic name so Hint does not print en", () => {
    const softened = softenContextHint("Watch the mapping partitive → en.", ["en"]);
    expect(softened).toBe("Watch the mapping partitive → quantity pronoun.");
    expect(hintLeaksEnYEtre(softened)).toBe(false);
    expect(leaksTargetCliticDump("partitive → en", ["en"])).toBe(false);
  });

  it("rewrites drill 2 source → en and être cues", () => {
    expect(hintLeaksEnYEtre(softenContextHint(DRILL2_CUE, ["en"]))).toBe(false);
    expect(hintLeaksEnYEtre(softenContextHint("Auxiliary: être. Use y for à la gare.", ["y"]))).toBe(
      false
    );
  });
});

describe("Hint vs Grammar Breakdown (novice-test drill 1)", () => {
  it("hint names the mechanic and does not dump TARGET CLITICS, en, y, or être", () => {
    const hint = buildPracticeHint(screenshotRoll(), SCREENSHOT_CUE);

    expect(hint.mechanic).toBe("partitive → quantity pronoun");
    expect(hint).not.toHaveProperty("targetClitics");
    expect(hint.auxiliary).toMatch(/transitive/i);
    expect(hint.frame).toBe("Labile-Transitive");
    expect(hint.contextCue).toBeTruthy();
    expect(leaksTargetCliticDump(hint.contextCue ?? "", ["en"])).toBe(false);
    expect(hint.contextCue?.toLowerCase()).not.toMatch(/target\s+clitics/);
    expect(hint.mechanics.map((m) => m.id)).toContain("en_no_agreement");
    expect(hint.mechanics.find((m) => m.id === "en_no_agreement")?.title).toMatch(
      /quantity replacement/i
    );
    expect(getMechanicInfo("en_no_agreement").title).toMatch(/partitive → en/);
    expectHintDoesNotLeak(hint);
  });

  it("Grammar Breakdown still dumps the target clitic and auxiliary", () => {
    const dump = grammarBreakdownFacts(screenshotRoll());
    expect(dump.targetClitics).toBe("en");
    expect(dump.auxiliary).toBe("avoir");
    expect(dump.mechanic).toBe("partitive → en");
    expect(dump.frame).toBe("Labile-Transitive (avoir)");
    expect(screenshotRoll().stage_audits[0]?.selected_label).toMatch(/clitics:\s*en/);
  });

  it("hides the fallback Auxiliary: dump from the hint cue", () => {
    const hint = buildPracticeHint(
      screenshotRoll(),
      "Auxiliary: avoir • Frame: Labile-Transitive (avoir) • Active mechanics: aux_eviction"
    );
    expect(hint.contextCue).toBeNull();
    expectHintDoesNotLeak(hint);
  });

  it("does not dump les as the hint answer on a definite COD", () => {
    const roll = screenshotRoll({
      determiner_mode: "definite",
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      target_clitics: ["les"],
      active_mechanics: ["aux_eviction", "direct_object_agreement", "fem_plural_agreement"],
    });
    const hint = buildPracticeHint(roll, "Use the clitic 'les' before the auxiliary.");
    expect(hint.mechanic).toBe("definite COD → preceding object pronoun");
    expect(leaksTargetCliticDump(hint.contextCue ?? "", ["les"])).toBe(false);
    expect(grammarBreakdownFacts(roll).targetClitics).toBe("les");
    expectHintDoesNotLeak(hint);
  });
});

describe("Hint vs Grammar Breakdown (novice-test-2 drill 2 — être + en)", () => {
  it("teaches de + place and subject agreement without printing en or être", () => {
    const hint = buildPracticeHint(drill2Roll(), DRILL2_CUE);
    expect(hint.mechanic).toBe("de + place → source locative pronoun");
    expect(hint.auxiliary).toMatch(/intransitive motion/i);
    expect(hint.frame).toBe("Labile-Intransitive");
    expect(hint.contextCue).toMatch(/source/i);
    expectHintDoesNotLeak(hint);

    const dump = grammarBreakdownFacts(drill2Roll());
    expect(dump.auxiliary).toBe("être");
    expect(dump.frame).toMatch(/être/);
    expect(dump.targetClitics).toBe("en");
    expect(dump.mechanic).toBe("de + place → en");
  });

  it("teaches à/dans/sur + place without printing y or être", () => {
    const hint = buildPracticeHint(
      arriverGareRoll(),
      "à/dans/sur + place → y. Auxiliary: être."
    );
    expect(hint.mechanic).toBe("à/dans/sur + place → location pronoun");
    expect(hint.frame).toBe("Standard Intransitive");
    expectHintDoesNotLeak(hint);
    expect(grammarBreakdownFacts(arriverGareRoll()).targetClitics).toBe("y");
    expect(grammarBreakdownFacts(arriverGareRoll()).auxiliary).toBe("être");
  });
});

describe("Fallback generation keeps en on a true partitive", () => {
  it("acheter + fromage rolls partitive → en and a soft hint", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(11),
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_passe_compose",
        forceFrameNodeId: "frame_standard_transitive",
        forceVerbNodeId: "verb_acheter",
        forceNounNodeId: "noun_fromage",
        forceDeterminerMode: "indefinite_partitive",
      });
      expect(roll.determiner_mode).toBe("indefinite_partitive");
      expect(roll.target_clitics).toEqual(["en"]);
      expect(hintMechanicLabel(roll)).toBe("partitive → quantity pronoun");
      expect(breakdownMechanicLabel(roll)).toBe("partitive → en");

      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      const hint = buildPracticeHint(roll, data.context_hint);
      expect(hint.mechanic).toBe("partitive → quantity pronoun");
      expect(hint).not.toHaveProperty("targetClitics");
      expect(leaksTargetCliticDump(hint.contextCue ?? "", roll.target_clitics)).toBe(false);
      expectHintDoesNotLeak(hint);
      expect(grammarBreakdownFacts(roll).targetClitics).toBe("en");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Practice Hint chrome", () => {
  it("keeps the accent bar hidden on mobile", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("buildPracticeHint");
    expect(src).toContain('data-practice-chrome="hint-link"');
    expect(src).not.toContain("rounded-md bg-zinc-950 border border-zinc-700");
  });

  it("does not print en, y, or être in Hint helper source strings", () => {
    const src = fs.readFileSync(HINT_SRC, "utf8");
    expect(src).toContain("source locative pronoun");
    expect(src).toContain("quantity pronoun");
    expect(src).toContain("location pronoun");
    expect(src).toContain("intransitive motion");
  });
});
