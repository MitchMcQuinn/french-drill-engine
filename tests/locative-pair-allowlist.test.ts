import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  isLocativePairAllowed,
  nounAllowsChez,
  nounAllowsLocativePP,
  resolveLocativePreposition,
} from "@/lib/engine/naturalness";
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

describe("locative pair allowlist", () => {
  it("allows descendre + escalier but blocks sortir/monter/venir + escalier", () => {
    expect(isLocativePairAllowed(node("verb_descendre"), node("noun_escalier"))).toBe(true);
    expect(isLocativePairAllowed(node("verb_sortir"), node("noun_escalier"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_monter"), node("noun_escalier"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_venir"), node("noun_escalier"))).toBe(false);
  });

  it("blocks monter + vélo and marks vélo non-locative", () => {
    expect(nounAllowsLocativePP(node("noun_velo"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_monter"), node("noun_velo"))).toBe(false);
  });

  it("blocks descendre/monter/venir + gare|hôtel; allows partir + gare", () => {
    expect(isLocativePairAllowed(node("verb_descendre"), node("noun_gare"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_monter"), node("noun_hotel"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_venir"), node("noun_hotel"))).toBe(false);
    expect(isLocativePairAllowed(node("verb_partir"), node("noun_gare"))).toBe(true);
    expect(isLocativePairAllowed(node("verb_arriver"), node("noun_hotel"))).toBe(true);
  });

  it("never picks chez for cave/bibliothèque", () => {
    expect(nounAllowsChez(node("noun_cave"))).toBe(false);
    expect(nounAllowsChez(node("noun_bibliotheque"))).toBe(false);
    const prep = resolveLocativePreposition({
      verb: node("verb_passer"),
      noun: node("noun_cave"),
      rng: () => 0.99,
    });
    expect(prep).not.toBe("chez");
  });

  it("never randomly rolls banned locative pairs", () => {
    const rng = makeSeededRng(44);
    for (const verbId of [
      "verb_monter",
      "verb_descendre",
      "verb_sortir",
      "verb_venir",
      "verb_passer",
    ] as const) {
      for (let i = 0; i < 30; i++) {
        const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
          rng,
          forceClauseNodeId: "clause_declarative",
          forceTenseNodeId: "tense_passe_compose",
          forceFrameNodeId:
            verbId === "verb_passer" || verbId === "verb_monter" || verbId === "verb_descendre" || verbId === "verb_sortir"
              ? "frame_labile_intransitive"
              : "frame_standard_intransitive",
          forceVerbNodeId: verbId,
        });
        expect(roll.complement_noun).toBeTruthy();
        expect(isLocativePairAllowed(roll.verb, roll.complement_noun!)).toBe(true);
        expect(roll.locked_preposition).not.toBe("chez");
        expect(roll.complement_noun?.lemma).not.toBe("vélo");
        if (verbId !== "verb_descendre") {
          expect(roll.complement_noun?.lemma).not.toBe("escalier");
        }
        if (verbId === "verb_descendre" || verbId === "verb_monter" || verbId === "verb_sortir") {
          expect(roll.complement_noun?.lemma).not.toBe("gare");
          expect(roll.complement_noun?.lemma).not.toBe("hôtel");
        }
      }
    }
  });
});
