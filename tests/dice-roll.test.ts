import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  formatFrenchComplement,
  getClauseCode,
  getFrameCode,
  getNounMeta,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCoreConjugationFrame,
  isDirectObjectFrame,
  isLocativeIntransitiveFrame,
} from "@/lib/engine/constraints";
import type { EngineConfigRecord } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-11-28T00:00:00.000Z",
};

function makeSeededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("6-Stage Weighted Dependency Engine (Constraint Pruning)", () => {
  it("records the six documented roll stages in order", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(7),
    });
    expect(roll.stage_audits.map((s) => [s.stage, s.name])).toEqual([
      [0, "Clause Form / Transformation"],
      [1, "Tense & Mood"],
      [2, "Syntactic Frame"],
      [3, "Verb (Auxiliary & Preposition Lock)"],
      [4, "Complement, Article & Modifiers"],
      [5, "Subject"],
    ]);
  });

  it("completes 100 randomized rolls without grammatical violations", () => {
    const rng = makeSeededRng(42);
    for (let i = 0; i < 100; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, { rng });
      expect(roll.stage_audits).toHaveLength(6);

      const clauseCode = getClauseCode(roll.clause_form);
      const tenseCode = getTenseCode(roll.tense_mood);
      const frameCode = getFrameCode(roll.syntactic_frame);
      const subjMeta = getSubjectMeta(roll.subject);

      // Invariant 1: Imperative <-> impératif présent & tu/nous/vous
      if (clauseCode === "imperative") {
        expect(tenseCode).toBe("imperatif_present");
        expect(subjMeta.imperative_allowed).toBe(true);
        expect(["tu", "nous", "vous"]).toContain(subjMeta.pronoun);
      } else {
        expect(tenseCode).not.toBe("imperatif_present");
      }

      // Invariant 2: Passive <-> transitive frames only
      if (clauseCode === "passive") {
        expect(["labile_transitive", "standard_transitive"]).toContain(frameCode);
        expect(roll.locked_auxiliary).toBe("être");
      }

      // Invariant 3: Impersonal <-> dummy subject il & impersonal-capable verb
      if (clauseCode === "impersonal") {
        expect(subjMeta.impersonal_only).toBe(true);
        expect(getVerbMeta(roll.verb).valency).toContain("impersonal");
      } else {
        expect(subjMeta.impersonal_only).toBe(false);
      }

      // Invariant 4: Complement noun matches semantic tags of verb
      if (roll.complement_noun) {
        const verbMeta = getVerbMeta(roll.verb);
        const nounTags = getNounMeta(roll.complement_noun).semantic_tags;
        const required = isLocativeIntransitiveFrame(frameCode)
          ? verbMeta.required_location_tags ?? []
          : verbMeta.required_object_tags ?? [];
        if (required.length > 0) {
          expect(nounTags.some((t) => required.includes(t))).toBe(true);
        }
      }

      if (isCoreConjugationFrame(frameCode)) {
        expect(roll.target_clitics).toEqual([]);
        expect(clauseCode).not.toBe("imperative");
      }

      if (frameCode === "standard_indirect") {
        expect(roll.locked_preposition).toBe("à");
        expect(roll.locked_auxiliary).toBe("avoir");
        expect(roll.target_clitics).toHaveLength(1);
        expect(["lui", "leur"]).toContain(roll.target_clitics[0]);
        expect(roll.target_clitics).not.toContain("le");
        expect(roll.target_clitics).not.toContain("la");
        expect(roll.target_clitics).not.toContain("y");
        expect(getNounMeta(roll.complement_noun!).semantic_tags).toContain("#person");
        expect(roll.active_mechanics).toContain("prep_pronoun_mismatch");
        expect(roll.active_mechanics).not.toContain("direct_object_agreement");
      }

      // Invariant 5: countable labile-transitive CODs never take partitive du/de la
      if (
        isDirectObjectFrame(frameCode) &&
        roll.complement_phrase
      ) {
        if (roll.complement_noun?.lemma === "dictionnaire") {
          expect(roll.complement_phrase).not.toBe("du dictionnaire");
        }
        // After ne … pas, rolled des/du/de la never stay as the COD article.
        if (
          clauseCode === "negative" &&
          !roll.locked_preposition &&
          (roll.determiner_mode === "indefinite" || roll.determiner_mode === "indefinite_partitive")
        ) {
          expect(roll.complement_phrase).not.toMatch(/^(des|du|de la|de l['’])\b/);
        }
      }
    }
  });

  it("enforces imperative pruning on Roll 1 and Roll 5", () => {
    const rng = makeSeededRng(101);
    for (let i = 0; i < 20; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_imperative",
      });
      expect(getTenseCode(roll.tense_mood)).toBe("imperatif_present");
      expect(["tu", "nous", "vous"]).toContain(getSubjectMeta(roll.subject).pronoun);
    }
  });

  it("enforces passive pruning on Roll 2 (transitive frames only)", () => {
    const rng = makeSeededRng(202);
    for (let i = 0; i < 20; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_passive",
      });
      expect(["labile_transitive", "standard_transitive"]).toContain(
        getFrameCode(roll.syntactic_frame)
      );
      expect(getVerbMeta(roll.verb).valency).toContain("transitive_direct");
    }
  });

  it("never rolls futur proche or infinitif passé under Passive", () => {
    const rng = makeSeededRng(203);
    for (let i = 0; i < 40; i++) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng,
        forceClauseNodeId: "clause_passive",
      });
      expect(getTenseCode(roll.tense_mood)).not.toBe("futur_proche");
      expect(getTenseCode(roll.tense_mood)).not.toBe("infinitif_passe");
      expect(getTenseCode(roll.tense_mood)).not.toBe("imperatif_present");
    }
  });

  it("rejects forcing Passive + futur proche", () => {
    expect(() =>
      executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(204),
        forceClauseNodeId: "clause_passive",
        forceTenseNodeId: "tense_futur_proche",
      })
    ).toThrow(/Forced tense .* was pruned/i);
  });

  it("rolls futur proche when that tense is forced", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(505),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_futur_proche",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
    });
    expect(getTenseCode(roll.tense_mood)).toBe("futur_proche");
    expect(roll.tense_mood.lemma).toBe("Futur proche");
    expect(roll.active_mechanics).not.toContain("aux_eviction");
  });

  it("rolls indicatif présent when that tense is forced", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(506),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
    });
    expect(getTenseCode(roll.tense_mood)).toBe("indicatif_present");
    expect(roll.tense_mood.lemma).toBe("Indicatif présent");
    expect(roll.active_mechanics).not.toContain("aux_eviction");
  });

  it("locks auxiliary avoir for labile_transitive and être for labile_intransitive", () => {
    const rng = makeSeededRng(303);

    const transRoll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng,
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_transitive",
      forceVerbNodeId: "verb_descendre",
    });
    expect(transRoll.locked_auxiliary).toBe("avoir");
    expect(transRoll.locked_preposition).toBeNull();
    expect(transRoll.active_mechanics).toContain("aux_eviction");

    const intransRoll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng,
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_passe_compose",
      forceFrameNodeId: "frame_labile_intransitive",
      forceVerbNodeId: "verb_descendre",
    });
    expect(intransRoll.locked_auxiliary).toBe("être");
    expect(["de", "dans"]).toContain(intransRoll.locked_preposition);
  });

  it("generates two-clitic clusters (se + y / se + en) for reflexive_preposition frame", () => {
    const rng = makeSeededRng(404);
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng,
      forceClauseNodeId: "clause_declarative",
      forceFrameNodeId: "frame_reflexive_preposition",
    });
    expect(roll.locked_auxiliary).toBe("être");
    expect(roll.target_clitics[0]).toBe("se");
    expect(["y", "en"]).toContain(roll.target_clitics[1]);
    expect(roll.active_mechanics).toContain("clitic_order");
  });

  it("handles French preposition-article contractions and elision accurately", () => {
    const escalier = SEED_NODES.find((n) => n.node_id === "noun_escalier")!;
    const bruit = SEED_NODES.find((n) => n.node_id === "noun_bruit")!;
    const cartons = SEED_NODES.find((n) => n.node_id === "noun_cartons")!;

    expect(
      formatFrenchComplement({ noun: escalier, preposition: "de", determinerMode: "definite" })
        .complementPhrase
    ).toBe("de l'escalier");

    expect(
      formatFrenchComplement({ noun: bruit, preposition: "de", determinerMode: "definite" })
        .complementPhrase
    ).toBe("du bruit");

    expect(
      formatFrenchComplement({ noun: cartons, preposition: "à", determinerMode: "definite" })
        .complementPhrase
    ).toBe("aux cartons");
  });
});
