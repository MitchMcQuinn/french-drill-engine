import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { conjugateSimpleTense } from "@/lib/llm/french-conjugation";
import {
  buildFallbackVerbReferenceTable,
  classifyFrenchVerb,
  generateVerbReferenceTable,
  shouldAttachVerbReferenceTable,
} from "@/lib/llm/verb-reference-table";
import type { EngineConfigRecord, GradeOutput, RollResult } from "@/lib/types";

const DEFAULT_CONFIG: EngineConfigRecord = {
  id: "default",
  mode: "static",
  dynamic_floor_pct: 5,
  dynamic_ceiling_pct: 40,
  decay_alpha: 0.35,
  active_phase: 3,
  updated_at: "2026-12-02T00:00:00.000Z",
};

function makeSeededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function coreEtrePresentNous(): RollResult {
  return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
    rng: makeSeededRng(31),
    forceClauseNodeId: "clause_declarative",
    forceTenseNodeId: "tense_indicatif_present",
    forceFrameNodeId: "frame_core_etre",
    forceVerbNodeId: "verb_etre",
    forceSubjectNodeId: "subj_nous",
  });
}

function descendrePasseCompose(): RollResult {
  return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
    rng: makeSeededRng(32),
    forceClauseNodeId: "clause_declarative",
    forceTenseNodeId: "tense_passe_compose",
    forceFrameNodeId: "frame_core_aux_etre",
    forceVerbNodeId: "verb_descendre",
    forceSubjectNodeId: "subj_marie",
  });
}

function envoyerFuturProche(): RollResult {
  return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
    rng: makeSeededRng(33),
    forceClauseNodeId: "clause_declarative",
    forceTenseNodeId: "tense_futur_proche",
    forceFrameNodeId: "frame_core_aux_avoir",
    forceVerbNodeId: "verb_envoyer",
    forceSubjectNodeId: "subj_marie",
  });
}

function gradeMiss(roll: RollResult, overrides: Partial<GradeOutput> = {}): GradeOutput {
  return {
    is_correct: false,
    line1_correct: false,
    line2_correct: true,
    canonical_correction: "x → x",
    canonical_line1: "x",
    canonical_line2: "x",
    feedback_summary: "Fix the verb.",
    error_nodes: [roll.verb.node_id],
    mastered_nodes: [],
    ...overrides,
  };
}

describe("classifyFrenchVerb", () => {
  it("flags être, avoir, and aller as 3e groupe irregular", () => {
    expect(classifyFrenchVerb("être")).toMatchObject({
      group: "3",
      irregular: true,
      group_label: "3e groupe",
    });
    expect(classifyFrenchVerb("avoir").group).toBe("3");
    expect(classifyFrenchVerb("aller").irregular).toBe(true);
  });

  it("treats regular -er as 1er groupe and stem-changers as irregular", () => {
    expect(classifyFrenchVerb("arriver")).toMatchObject({
      group: "1",
      irregular: false,
      group_label: "1er groupe (-er)",
    });
    expect(classifyFrenchVerb("envoyer")).toMatchObject({
      group: "1",
      irregular: true,
      irregular_note: "radical variable",
    });
    expect(classifyFrenchVerb("acheter").irregular).toBe(true);
  });

  it("treats finir-type -ir as 2e groupe and partir/ouvrir as 3e", () => {
    expect(classifyFrenchVerb("finir")).toMatchObject({ group: "2", irregular: false });
    expect(classifyFrenchVerb("sortir")).toMatchObject({ group: "3", irregular: true });
    expect(classifyFrenchVerb("ouvrir").group).toBe("3");
    expect(classifyFrenchVerb("se souvenir").group).toBe("3");
  });

  it("treats -re verbs as 3e groupe", () => {
    expect(classifyFrenchVerb("descendre")).toMatchObject({ group: "3", irregular: true });
  });
});

describe("shouldAttachVerbReferenceTable", () => {
  it("attaches when Line 1 is wrong", () => {
    const roll = coreEtrePresentNous();
    expect(shouldAttachVerbReferenceTable(gradeMiss(roll), roll)).toBe(true);
  });

  it("skips a fully correct grade", () => {
    const roll = coreEtrePresentNous();
    expect(
      shouldAttachVerbReferenceTable(
        gradeMiss(roll, {
          is_correct: true,
          line1_correct: true,
          line2_correct: true,
          error_nodes: [],
        }),
        roll
      )
    ).toBe(false);
  });

  it("skips a Line-2-only clitic miss", () => {
    const roll = descendrePasseCompose();
    expect(
      shouldAttachVerbReferenceTable(
        gradeMiss(roll, {
          line1_correct: true,
          line2_correct: false,
          error_nodes: ["clitic_order"],
        }),
        roll
      )
    ).toBe(false);
  });
});

describe("fallback conjugation table", () => {
  it("builds the présent of être and highlights nous", () => {
    const table = buildFallbackVerbReferenceTable(coreEtrePresentNous());
    expect(table.infinitive).toBe("être");
    expect(table.tense_mood_code).toBe("indicatif_present");
    expect(table.group_label).toBe("3e groupe");
    expect(table.irregular).toBe(true);
    expect(table.rows).toHaveLength(6);
    expect(table.rows.map((r) => r.form)).toEqual([
      "suis",
      "es",
      "est",
      "sommes",
      "êtes",
      "sont",
    ]);
    const nous = table.rows.find((r) => r.pronoun === "nous");
    expect(nous?.highlight).toBe(true);
    expect(table.rows.filter((r) => r.highlight)).toHaveLength(1);
  });

  it("builds passé composé with être + participle for descendre", () => {
    const table = buildFallbackVerbReferenceTable(descendrePasseCompose());
    expect(table.tense_mood_code).toBe("passe_compose");
    expect(table.group).toBe("3");
    const je = table.rows[0];
    expect(je?.pronoun).toBe("je");
    expect(je?.form).toMatch(/suis descendu\(e\)/);
    const elle = table.rows.find((r) => /elle/.test(r.pronoun));
    expect(elle?.highlight).toBe(true);
    expect(table.notes).toMatch(/accorde/i);
  });

  it("builds futur proche as aller + infinitive", () => {
    const table = buildFallbackVerbReferenceTable(envoyerFuturProche());
    expect(table.tense_mood_code).toBe("futur_proche");
    expect(table.group).toBe("1");
    expect(table.irregular_note).toBe("radical variable");
    expect(table.rows[0]?.form).toBe("vais envoyer");
    expect(table.rows[2]?.form).toBe("va envoyer");
    expect(table.notes).toMatch(/Aller/i);
  });

  it("elides je before avoir", () => {
    const roll = executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
      rng: makeSeededRng(34),
      forceClauseNodeId: "clause_declarative",
      forceTenseNodeId: "tense_indicatif_present",
      forceFrameNodeId: "frame_core_avoir",
      forceVerbNodeId: "verb_avoir",
      forceSubjectNodeId: "subj_tu",
    });
    const table = buildFallbackVerbReferenceTable(roll);
    expect(table.rows[0]).toMatchObject({ pronoun: "j'", form: "ai" });
  });
});

describe("generateVerbReferenceTable", () => {
  it("uses the mechanical fallback when Gemini is unset", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const table = await generateVerbReferenceTable(coreEtrePresentNous());
      expect(table.rows.map((r) => r.form)).toContain("sommes");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("aller present fallback", () => {
  it("conjugates aller in the present", () => {
    expect(conjugateSimpleTense("aller", "indicatif_present", 1, "sg")).toBe("vais");
    expect(conjugateSimpleTense("aller", "indicatif_present", 3, "pl")).toBe("vont");
  });
});

describe("Practice wiring", () => {
  it("renders the conjugation table in grade results and generates it from a JSON schema", () => {
    const workspace = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const route = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/drill/grade/route.ts"),
      "utf8"
    );
    const generator = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/llm/verb-reference-table.ts"),
      "utf8"
    );
    expect(workspace).toContain('data-practice-chrome="verb-reference"');
    expect(workspace).toContain("conjugation_table");
    expect(workspace).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
    expect(route).toContain("generateVerbReferenceTable");
    expect(route).toContain("shouldAttachVerbReferenceTable");
    expect(generator).toContain("GEMINI_TABLE_SCHEMA");
    expect(generator).toContain("generateStructuredJson");
    expect(generator).toContain("You are a French conjugation reference");
  });
});
