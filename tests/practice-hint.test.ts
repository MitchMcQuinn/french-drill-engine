import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { getMechanicInfo } from "@/lib/mechanics";
import {
  buildPracticeHint,
  grammarBreakdownFacts,
  hintMechanicLabel,
  leaksTargetCliticDump,
  softenContextHint,
} from "@/lib/practice-hint";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord, RollResult } from "@/lib/types";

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

const SCREENSHOT_CUE =
  "Pay attention to auxiliary choice with transitive 'descendre' and the agreement rule when using the clitic 'en'.";

describe("hintMechanicLabel", () => {
  it("names the screenshot drill as partitive → en", () => {
    expect(hintMechanicLabel(screenshotRoll())).toBe("partitive → en");
  });

  it("names indefinite un/une without dumping this drill's clitic list", () => {
    expect(
      hintMechanicLabel(
        screenshotRoll({
          determiner_mode: "indefinite",
          determiner_surface: "un",
          complement_noun: node("noun_dictionnaire"),
          complement_phrase: "un dictionnaire",
        })
      )
    ).toBe("indefinite un/une → en");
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

  it("names locative à/dans/sur → y without a target-clitic dump", () => {
    expect(
      hintMechanicLabel(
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
      )
    ).toBe("à/dans/sur + place → y");
  });
});

describe("softenContextHint (screenshot leak)", () => {
  it("strips the clitic 'en' answer while keeping the rest of the cue", () => {
    const softened = softenContextHint(SCREENSHOT_CUE, ["en"]);
    expect(leaksTargetCliticDump(SCREENSHOT_CUE, ["en"])).toBe(true);
    expect(leaksTargetCliticDump(softened, ["en"])).toBe(false);
    expect(softened.toLowerCase()).not.toMatch(/clitic\s+['"]?en['"]?/);
    expect(softened).toMatch(/auxiliary choice/i);
    expect(softened).toMatch(/object pronoun/i);
  });

  it("keeps a partitive → en mechanic name", () => {
    expect(softenContextHint("Watch the mapping partitive → en.", ["en"])).toBe(
      "Watch the mapping partitive → en."
    );
    expect(leaksTargetCliticDump("partitive → en", ["en"])).toBe(false);
  });
});

describe("Hint vs Grammar Breakdown (novice-test drill 1)", () => {
  it("hint names the mechanic and does not dump TARGET CLITICS", () => {
    const hint = buildPracticeHint(screenshotRoll(), SCREENSHOT_CUE);

    expect(hint.mechanic).toBe("partitive → en");
    expect(hint).not.toHaveProperty("targetClitics");
    expect(hint.auxiliary).toBe("avoir");
    expect(hint.frame).toBe("Labile-Transitive (avoir)");
    expect(hint.contextCue).toBeTruthy();
    expect(leaksTargetCliticDump(hint.contextCue ?? "", ["en"])).toBe(false);
    expect(hint.contextCue?.toLowerCase()).not.toMatch(/target\s+clitics/);
    expect(hint.mechanics.map((m) => m.id)).toContain("en_no_agreement");
    expect(getMechanicInfo("en_no_agreement").title).toMatch(/partitive → en/);
  });

  it("Grammar Breakdown still dumps the target clitic", () => {
    const dump = grammarBreakdownFacts(screenshotRoll());
    expect(dump.targetClitics).toBe("en");
    expect(dump.auxiliary).toBe("avoir");
    expect(dump.mechanic).toBe("partitive → en");
    expect(screenshotRoll().stage_audits[0]?.selected_label).toMatch(/clitics:\s*en/);
  });

  it("hides the fallback Auxiliary: dump from the hint cue", () => {
    const hint = buildPracticeHint(
      screenshotRoll(),
      "Auxiliary: avoir • Frame: Labile-Transitive (avoir) • Active mechanics: aux_eviction"
    );
    expect(hint.contextCue).toBeNull();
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
      expect(hintMechanicLabel(roll)).toBe("partitive → en");

      const { data, provider } = await renderDrillPrompt(roll);
      expect(provider).toBe("fallback");
      const hint = buildPracticeHint(roll, data.context_hint);
      expect(hint.mechanic).toBe("partitive → en");
      expect(hint).not.toHaveProperty("targetClitics");
      expect(leaksTargetCliticDump(hint.contextCue ?? "", roll.target_clitics)).toBe(false);
      expect(grammarBreakdownFacts(roll).targetClitics).toBe("en");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
