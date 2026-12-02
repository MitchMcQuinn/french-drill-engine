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
  pinLocalFacts,
} from "@/lib/llm/verb-reference-table";
import type { EngineConfigRecord, RollResult } from "@/lib/types";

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

function resterImperativeVous(): RollResult {
  return executeSixStageRoll(SEED_NODES, DEFAULT_CONFIG, {
    rng: makeSeededRng(35),
    forceClauseNodeId: "clause_imperative",
    forceTenseNodeId: "tense_imperatif_present",
    forceFrameNodeId: "frame_standard_intransitive",
    forceVerbNodeId: "verb_rester",
    forceSubjectNodeId: "subj_vous",
  });
}

const DASH_IMPERATIVE_TABLE = {
  infinitive: "rester",
  tense_mood_label: "Impératif présent",
  tense_mood_code: "imperatif_present",
  group: "1" as const,
  group_label: "1er groupe (-er)",
  irregular: false,
  irregular_note: "",
  notes: "",
  rows: [
    { pronoun: "je", form: "—", highlight: false },
    { pronoun: "tu", form: "—", highlight: false },
    { pronoun: "il/elle/on", form: "—", highlight: false },
    { pronoun: "nous", form: "—", highlight: false },
    { pronoun: "vous", form: "—", highlight: false },
    { pronoun: "ils/elles", form: "—", highlight: false },
  ],
};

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

  it("shows a full 6-person imperative table with dashes for unused persons", () => {
    const table = buildFallbackVerbReferenceTable(resterImperativeVous());
    expect(table.rows).toHaveLength(6);
    expect(table.rows.map((r) => r.pronoun)).toEqual([
      "je",
      "tu",
      "il/elle/on",
      "nous",
      "vous",
      "ils/elles",
    ]);
    expect(table.rows.map((r) => r.form)).toEqual(["—", "reste", "—", "restons", "restez", "—"]);
    expect(table.rows.find((r) => r.pronoun === "vous")?.highlight).toBe(true);
    expect(table.rows.filter((r) => r.highlight)).toHaveLength(1);
    expect(table.notes).toMatch(/tu, nous et vous/i);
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

describe("pinLocalFacts imperative", () => {
  it("fills tu/nous/vous from the local conjugator when Gemini leaves dashes", () => {
    const table = pinLocalFacts(DASH_IMPERATIVE_TABLE, resterImperativeVous());
    expect(table.rows.map((r) => r.form)).toEqual(["—", "reste", "—", "restons", "restez", "—"]);
    expect(table.rows.find((r) => r.pronoun === "vous")?.highlight).toBe(true);
  });

  it("keeps Gemini command forms when expanding a 3-row table", () => {
    const table = pinLocalFacts(
      {
        ...DASH_IMPERATIVE_TABLE,
        rows: [
          { pronoun: "tu", form: "reste", highlight: false },
          { pronoun: "nous", form: "restons", highlight: false },
          { pronoun: "vous", form: "restez", highlight: false },
        ],
      },
      resterImperativeVous()
    );
    expect(table.rows).toHaveLength(6);
    expect(table.rows.map((r) => r.form)).toEqual(["—", "reste", "—", "restons", "restez", "—"]);
  });

  it("maps unlabeled 3-row Gemini tables by order and still dashes unused persons", () => {
    const table = pinLocalFacts(
      {
        ...DASH_IMPERATIVE_TABLE,
        rows: [
          { pronoun: "2sg", form: "reste", highlight: false },
          { pronoun: "1pl", form: "restons", highlight: false },
          { pronoun: "2pl", form: "restez", highlight: false },
        ],
      },
      resterImperativeVous()
    );
    expect(table.rows.map((r) => r.form)).toEqual(["—", "reste", "—", "restons", "restez", "—"]);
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
    expect(workspace).toContain('data-practice-chrome="verb-reference-note"');
    expect(workspace).toContain("conjugation_table");
    const note = workspace.indexOf('data-practice-chrome="verb-reference-note"');
    const table = workspace.indexOf('<table className="w-full text-sm table-fixed">');
    expect(note).toBeGreaterThan(workspace.indexOf('data-practice-chrome="verb-reference"'));
    expect(table).toBeGreaterThan(note);
    expect(workspace).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
    expect(route).toContain("generateVerbReferenceTable");
    expect(route).toContain("conjugation_table: conjugationTable");
    expect(route).not.toContain("shouldAttachVerbReferenceTable");
    expect(generator).toContain("GEMINI_TABLE_SCHEMA");
    expect(generator).toContain("generateStructuredJson");
    expect(generator).toContain("You are a French conjugation reference");
  });
});
