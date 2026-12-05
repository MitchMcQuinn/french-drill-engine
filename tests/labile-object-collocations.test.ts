import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  getCompatibleNouns,
  getFrameCode,
  getNounMeta,
  getVerbMeta,
} from "@/lib/engine/constraints";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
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

function node(id: string) {
  const found = SEED_NODES.find((n) => n.node_id === id);
  if (!found) throw new Error(`missing seed node ${id}`);
  return found;
}

describe("labile verb × object collocations", () => {
  it("tags bringable CODs for monter/descendre/sortir/rentrer and not keys/tools", () => {
    const bringable = new Set(
      getCompatibleNouns(SEED_NODES.filter((n) => n.category === "noun"), node("verb_descendre"), "labile_transitive").map(
        (n) => n.lemma
      )
    );
    expect(bringable.has("valise")).toBe(true);
    expect(bringable.has("cartons")).toBe(true);
    expect(bringable.has("poubelles")).toBe(true);
    expect(bringable.has("escalier")).toBe(true);
    expect(bringable.has("clé")).toBe(false);
    expect(bringable.has("ordinateur")).toBe(false);
    expect(bringable.has("dictionnaire")).toBe(false);
  });

  it("limits passer transitive CODs to events", () => {
    const lemmas = getCompatibleNouns(
      SEED_NODES.filter((n) => n.category === "noun"),
      node("verb_passer"),
      "labile_transitive"
    ).map((n) => n.lemma);
    expect(lemmas.sort()).toEqual(["réunion", "vacances"].sort());
  });

  it("keeps entrer intransitive-only (no labile transitive COD path)", () => {
    const meta = getVerbMeta(node("verb_entrer"));
    expect(meta.valency).toEqual(["intransitive_motion"]);
    expect(meta.required_object_tags ?? []).toEqual([]);
    expect(
      getCompatibleNouns(
        SEED_NODES.filter((n) => n.category === "noun"),
        node("verb_entrer"),
        "labile_transitive"
      )
    ).toEqual([]);
  });

  it("never randomly rolls clé as a labile-transitive COD for motion verbs", () => {
    const rng = makeSeededRng(91);
    const verbs = ["verb_descendre", "verb_monter", "verb_sortir", "verb_rentrer", "verb_passer"] as const;
    for (const verbId of verbs) {
      for (let i = 0; i < 25; i++) {
        const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
          rng,
          forceClauseNodeId: "clause_declarative",
          forceTenseNodeId: "tense_passe_compose",
          forceFrameNodeId: "frame_labile_transitive",
          forceVerbNodeId: verbId,
        });
        expect(getFrameCode(roll.syntactic_frame)).toBe("labile_transitive");
        expect(roll.complement_noun?.lemma).not.toBe("clé");
        expect(roll.complement_noun?.lemma).not.toBe("architecture");
        expect(roll.complement_noun?.lemma).not.toBe("proposition");
        const required = getVerbMeta(roll.verb).required_object_tags ?? [];
        const tags = getNounMeta(roll.complement_noun!).semantic_tags;
        expect(tags.some((t) => required.includes(t))).toBe(true);
      }
    }
  });

  it("fails closed when no compatible nouns remain (no full-lexicon fallback)", () => {
    const abstractOnly = SEED_NODES.filter(
      (n) => n.category !== "noun" || ["architecture", "proposition", "erreur", "bruit", "politique"].includes(n.lemma)
    );
    expect(() =>
      executeSixStageRoll(abstractOnly, DEFAULT_CONFIG, {
        rng: makeSeededRng(1),
        forceClauseNodeId: "clause_declarative",
        forceFrameNodeId: "frame_labile_transitive",
        forceVerbNodeId: "verb_descendre",
      })
    ).toThrow(/compatible|feasible/i);
  });
});
