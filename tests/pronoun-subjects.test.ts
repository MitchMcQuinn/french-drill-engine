import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import {
  getSubjectMeta,
  pruneSubjectsForClause,
} from "@/lib/engine/constraints";
import { sortConfigSubjectNodes } from "@/lib/config-ux";
import { rolledSubjectIsNamedNp } from "@/lib/llm/line2-instruction";
import {
  estCeQuePrefix,
  joinSubjectToFollowing,
} from "@/lib/llm/prompt-renderer";
import type { EngineConfigRecord } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "dynamic",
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

const PRONOUN_SUBJECT_IDS = [
  "subj_je",
  "subj_tu",
  "subj_il",
  "subj_elle",
  "subj_on",
  "subj_nous",
  "subj_vous",
  "subj_ils",
  "subj_elles",
] as const;

describe("Subject pronoun seeds", () => {
  it("seeds je, il, elle, on, ils, and elles alongside tu/nous/vous", () => {
    const ids = SEED_NODES.filter((n) => n.category === "subject").map((n) => n.node_id);
    for (const id of PRONOUN_SUBJECT_IDS) {
      expect(ids).toContain(id);
    }
    expect(getSubjectMeta(node("subj_je"))).toMatchObject({
      person: 1,
      number: "sg",
      pronoun: "je",
      imperative_allowed: false,
    });
    expect(getSubjectMeta(node("subj_on"))).toMatchObject({
      person: 3,
      number: "sg",
      pronoun: "on",
      impersonal_only: false,
    });
    expect(getSubjectMeta(node("subj_elle")).pronoun).toBe("elle");
    expect(getSubjectMeta(node("subj_il")).impersonal_only).toBe(false);
    expect(getSubjectMeta(node("subj_impersonal_il")).impersonal_only).toBe(true);
  });

  it("keeps pronoun subjects out of imperative and dummy il out of declaratives", () => {
    const subjects = SEED_NODES.filter((n) => n.category === "subject");
    const declarative = pruneSubjectsForClause(subjects, node("clause_declarative"));
    const imperative = pruneSubjectsForClause(subjects, node("clause_imperative"));
    const impersonal = pruneSubjectsForClause(subjects, node("clause_impersonal"));

    expect(declarative.survivors.map((s) => s.node_id)).toEqual(
      expect.arrayContaining(["subj_je", "subj_elle", "subj_on", "subj_ils"])
    );
    expect(declarative.survivors.map((s) => s.node_id)).not.toContain("subj_impersonal_il");

    expect(imperative.survivors.map((s) => s.node_id).sort()).toEqual(
      ["subj_nous", "subj_tu", "subj_vous"].sort()
    );

    expect(impersonal.survivors.map((s) => s.node_id)).toEqual(["subj_impersonal_il"]);
  });

  it("rolls je / elle / on on declarative core être", () => {
    for (const subjectId of ["subj_je", "subj_elle", "subj_on"] as const) {
      const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
        rng: makeSeededRng(11),
        forceClauseNodeId: "clause_declarative",
        forceTenseNodeId: "tense_indicatif_present",
        forceFrameNodeId: "frame_core_etre",
        forceVerbNodeId: "verb_etre",
        forceSubjectNodeId: subjectId,
      });
      expect(roll.subject.node_id).toBe(subjectId);
      expect(rolledSubjectIsNamedNp(roll)).toBe(false);
    }
  });

  it("gives every subject a description and example", () => {
    const subjects = SEED_NODES.filter((n) => n.category === "subject");
    expect(subjects.length).toBeGreaterThanOrEqual(15);
    for (const subject of subjects) {
      expect(typeof subject.metadata.description).toBe("string");
      expect(String(subject.metadata.description).length).toBeGreaterThan(12);
      expect(typeof subject.metadata.example).toBe("string");
      expect(String(subject.metadata.example)).toMatch(/[.!?]$/);
    }
    expect(String(node("subj_marie").metadata.example)).toBe("Marie est à la gare.");
    expect(String(node("subj_tu").metadata.example)).toBe("Tu es à la gare.");
    expect(String(node("subj_impersonal_il").metadata.example)).toMatch(/Il est arrivé/i);
  });

  it("lists pronouns first on Config", () => {
    const sorted = sortConfigSubjectNodes(
      SEED_NODES.filter((n) => n.category === "subject")
    ).map((n) => n.lemma);
    expect(sorted.slice(0, 9)).toEqual([
      "Je",
      "Tu",
      "Il",
      "Elle",
      "On",
      "Nous",
      "Vous",
      "Ils",
      "Elles",
    ]);
    expect(sorted[sorted.length - 1]).toBe("Il (impersonnel)");
  });
});

describe("Pronoun subject elision", () => {
  it("elides je before a vowel and que before il/elle/on", () => {
    expect(joinSubjectToFollowing("Je", "ai une clé.")).toBe("J'ai une clé.");
    expect(joinSubjectToFollowing("je", "étais à la gare.")).toBe("j'étais à la gare.");
    expect(joinSubjectToFollowing("Je", "suis à la gare.")).toBe("Je suis à la gare.");
    expect(joinSubjectToFollowing("Elle", "est à la gare.")).toBe("Elle est à la gare.");
    expect(estCeQuePrefix("elle")).toBe("Est-ce qu'");
    expect(estCeQuePrefix("on")).toBe("Est-ce qu'");
    expect(estCeQuePrefix("je")).toBe("Est-ce que ");
    expect(estCeQuePrefix("Marie")).toBe("Est-ce que ");
  });
});
