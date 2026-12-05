import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearActiveAdaptiveRollRules,
  disableAdaptiveRollRule,
  listAdaptiveRollRules,
  listGateRerolls,
  listGenerationOutcomes,
  recordGateReroll,
  recordGenerationOutcome,
} from "@/db/repository";
import { explainAdaptiveRule } from "@/lib/adaptive-constraints";
import {
  buildRerollHealthTimeline,
  filterRerollCatalogItems,
  parseRerollHealthRecentLimit,
  readStoredRerollHealthRecentLimitRaw,
  REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY,
  rerollBanChipLabel,
  rerollCatalogFacets,
  rerollHealthSummary,
  selectRecentGenerationOutcomes,
  serializeRerollHealthRecentLimitRaw,
  rerollOutcomeLabel,
  writeStoredRerollHealthRecentLimitRaw,
} from "@/lib/reroll-catalog-ux";
import type { GateRerollRecord } from "@/db/repository";
import type { NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";
import { runNaturalFrenchGateLoop } from "@/lib/llm/natural-french-gate";

const ROOT = process.cwd();

function stubNode(id: string, category: NodeRecord["category"], lemma: string): NodeRecord {
  return {
    node_id: id,
    category,
    lemma,
    metadata: { label: lemma },
    config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
    stats: { attempts: 0, errors: 0, last_seen: null },
  };
}

function stubRoll(): RollResult {
  return {
    roll_id: "roll-reroll-test",
    mode_used: "static",
    clause_form: stubNode("clause_aff", "clause_form", "Affirmative"),
    tense_mood: stubNode("tense_pres", "tense_mood", "Présent"),
    syntactic_frame: stubNode("frame_cop", "syntactic_frame", "Copula"),
    verb: stubNode("verb_etre", "verb", "être"),
    locked_auxiliary: "être",
    locked_preposition: null,
    complement_noun: null,
    determiner_mode: "none",
    determiner_surface: null,
    complement_phrase: "à la gare",
    modifier_adverb: null,
    modifier_adjective: null,
    relative_or_demo_pronoun: null,
    target_clitics: [],
    subject: stubNode("subj_marie", "subject", "Marie"),
    active_mechanics: [],
    stage_audits: [],
  };
}

function stubPrompt(): PromptRenderOutput {
  return {
    target_verb_display: "être",
    line1_prompt: "Marie ___ à la gare.",
    line2_instruction: "Rewrite",
    context_hint: "",
    expected_line1_canonical: "Marie est à la gare.",
    expected_line2_canonical: "Elle y est.",
  };
}

describe("reroll catalog", () => {
  beforeEach(() => {
    // Isolation: each test records distinct reasons; list reads newest first.
  });

  it("persists denied drafts with the gate reason", () => {
    const marker = `test_reason_${Date.now()}`;
    const saved = recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: marker,
      willReroll: true,
      roll: stubRoll(),
      prompt: stubPrompt(),
      llmProvider: "fallback",
      viewerId: "test:viewer",
    });
    expect(saved.reason).toBe(marker);
    expect(saved.will_reroll).toBe(true);
    expect(saved.verb).toBe("être");
    expect(saved.subject).toBe("Marie");
    expect(saved.ban_applied).toBe(false);
    expect(saved.ban_id).toBeNull();

    const listed = listGateRerolls();
    const found = listed.find((row) => row.id === saved.id);
    expect(found?.reason).toBe(marker);
    expect(found?.line1_prompt).toContain("Marie");
  });

  it("persists permanent-ban metadata on a denied roll", () => {
    const marker = `ban_reason_${Date.now()}`;
    const saved = recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: marker,
      willReroll: true,
      roll: stubRoll(),
      prompt: stubPrompt(),
      llmProvider: "gemini",
      viewerId: "test:viewer",
      ban: {
        id: "ban_test_xyz",
        kind: "clause_verb",
        label: "Passive × passer",
      },
    });
    expect(saved.ban_applied).toBe(true);
    expect(saved.ban_kind).toBe("clause_verb");
    expect(saved.ban_id).toBe("ban_test_xyz");
    expect(saved.ban_label).toBe("Passive × passer");
    expect(rerollBanChipLabel(saved)).toBe("Ban · Passive × passer");

    const found = listGateRerolls().find((row) => row.id === saved.id);
    expect(found?.ban_applied).toBe(true);
    expect(found?.ban_label).toBe("Passive × passer");
    expect(rerollBanChipLabel(found!)).toBe("Ban · Passive × passer");
  });

  it("labels ban chips for the Rerolls UI", () => {
    const base = {
      id: "r1",
      created_at: "",
      catalog_key: "",
      attempt: 1,
      max_attempts: 3,
      reason: "awkward",
      will_reroll: true,
      verb: "",
      tense: "",
      clause_form: "",
      frame: "",
      subject: "",
      complement: "",
      line1_prompt: "",
      expected_line1: "",
      expected_line2: "",
      llm_provider: "",
      roll: null,
      prompt: null,
      viewer_id: "",
      ban_applied: false,
      ban_kind: null,
      ban_id: null,
      ban_label: "",
    } satisfies GateRerollRecord;
    expect(rerollBanChipLabel(base)).toBeNull();
    expect(
      rerollBanChipLabel({
        ...base,
        ban_applied: true,
        ban_label: "Passive × passer",
      })
    ).toBe("Ban · Passive × passer");
    expect(
      rerollBanChipLabel({
        ...base,
        ban_applied: true,
        ban_kind: "verb_noun_frame",
        ban_label: "",
      })
    ).toBe("Ban · verb_noun_frame");
    expect(rerollBanChipLabel({ ...base, ban_applied: true })).toBe("Ban applied");
  });

  it("activates a guarded adaptive rule after repeated locative rerolls", () => {
    const marker = `locative repeated ${Date.now()}`;
    const roll = {
      ...stubRoll(),
      syntactic_frame: {
        ...stubNode("frame_core_aux_etre", "syntactic_frame", "Core Auxiliary Être"),
        metadata: { label: "Core Auxiliary Être", code: "core_aux_etre" },
      },
      verb: stubNode("verb_monter", "verb", "monter"),
      complement_noun: stubNode("noun_cave", "noun", "cave"),
      locked_preposition: "dans",
      determiner_mode: "definite" as const,
      determiner_surface: "la",
      complement_phrase: "dans la cave",
      active_mechanics: ["aux_eviction", "negation_framing"],
    };
    const prompt = {
      ...stubPrompt(),
      line1_prompt: "Il ne ______ pas monté dans la cave.",
      expected_line1_canonical: "Il n'est pas monté dans la cave.",
    };
    recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: `${marker} locative mismatch`,
      willReroll: true,
      roll,
      prompt,
      llmProvider: "gemini",
      viewerId: "test:viewer",
    });
    recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: `${marker} wrong preposition for location`,
      willReroll: true,
      roll: { ...roll, roll_id: "roll-reroll-test-2" },
      prompt,
      llmProvider: "gemini",
      viewerId: "test:viewer",
    });
    const active = listAdaptiveRollRules({ activeOnly: true, limit: 50 });
    const found = active.find(
      (rule) =>
        rule.verb_node_id === "verb_monter" &&
        rule.noun_node_id === "noun_cave" &&
        rule.frame_code === "core_aux_etre"
    );
    expect(found?.active).toBe(true);
    expect(found?.hit_count).toBeGreaterThanOrEqual(2);
    expect(explainAdaptiveRule(found!)).toMatch(/temporarily blocked/i);
  });

  it("lets admins disable one adaptive rule or clear the active set", () => {
    const active = listAdaptiveRollRules({ activeOnly: true, limit: 50 });
    const first = active[0];
    if (!first) return;
    const disabled = disableAdaptiveRollRule(first.rule_key);
    expect(disabled?.active).toBe(false);

    recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: `clear active locative ${Date.now()} locative mismatch`,
      willReroll: true,
      roll: {
        ...stubRoll(),
        roll_id: "roll-clear-1",
        syntactic_frame: {
          ...stubNode("frame_core_aux_etre", "syntactic_frame", "Core Auxiliary Être"),
          metadata: { label: "Core Auxiliary Être", code: "core_aux_etre" },
        },
        verb: stubNode("verb_monter", "verb", "monter"),
        complement_noun: stubNode("noun_cave", "noun", "cave"),
        locked_preposition: "dans",
        determiner_mode: "definite" as const,
        determiner_surface: "la",
        complement_phrase: "dans la cave",
      },
      prompt: {
        ...stubPrompt(),
        line1_prompt: "Il ne ______ pas monté dans la cave.",
        expected_line1_canonical: "Il n'est pas monté dans la cave.",
      },
      llmProvider: "gemini",
      viewerId: "test:viewer",
    });
    recordGateReroll({
      attempt: 1,
      maxAttempts: 3,
      reason: `clear active locative ${Date.now()} wrong preposition for location`,
      willReroll: true,
      roll: {
        ...stubRoll(),
        roll_id: "roll-clear-2",
        syntactic_frame: {
          ...stubNode("frame_core_aux_etre", "syntactic_frame", "Core Auxiliary Être"),
          metadata: { label: "Core Auxiliary Être", code: "core_aux_etre" },
        },
        verb: stubNode("verb_monter", "verb", "monter"),
        complement_noun: stubNode("noun_cave", "noun", "cave"),
        locked_preposition: "dans",
        determiner_mode: "definite" as const,
        determiner_surface: "la",
        complement_phrase: "dans la cave",
      },
      prompt: {
        ...stubPrompt(),
        line1_prompt: "Il ne ______ pas monté dans la cave.",
        expected_line1_canonical: "Il n'est pas monté dans la cave.",
      },
      llmProvider: "gemini",
      viewerId: "test:viewer",
    });
    expect(listAdaptiveRollRules({ activeOnly: true, limit: 50 }).length).toBeGreaterThanOrEqual(1);
    const cleared = clearActiveAdaptiveRollRules();
    expect(cleared).toBeGreaterThanOrEqual(1);
    expect(listAdaptiveRollRules({ activeOnly: true, limit: 50 })).toHaveLength(0);
  });

  it("filters and labels catalog rows", () => {
    const items = [
      {
        id: "a",
        created_at: "2026-01-01T00:00:00.000Z",
        catalog_key: "decl|pres|cod|verb_ouvrir|noun_porte|subj_nous|definite|||",
        attempt: 1,
        max_attempts: 3,
        reason: "unidiomatic",
        will_reroll: true,
        verb: "ouvrir",
        tense: "Présent",
        clause_form: "Affirmative",
        frame: "COD",
        subject: "Nous",
        complement: "la porte",
        line1_prompt: "Nous ___ la porte.",
        expected_line1: "Nous ouvrons la porte.",
        expected_line2: "Nous l'ouvrons.",
        llm_provider: "gemini",
        roll: null,
        prompt: null,
        viewer_id: "",
        ban_applied: true,
        ban_kind: "verb_noun_frame",
        ban_id: "ban_ouvrir_porte",
        ban_label: "ouvrir × porte · COD",
      },
      {
        id: "b",
        created_at: "2026-01-02T00:00:00.000Z",
        catalog_key: "neg|pc|cop|verb_etre||subj_julien|none|||",
        attempt: 3,
        max_attempts: 3,
        reason: "incoherent situation",
        will_reroll: false,
        verb: "être",
        tense: "Passé composé",
        clause_form: "Negative",
        frame: "Copula",
        subject: "Julien",
        complement: "",
        line1_prompt: "Julien n'___ pas là.",
        expected_line1: "Julien n'a pas été là.",
        expected_line2: "Il n'y a pas été.",
        llm_provider: "gemini",
        roll: null,
        prompt: null,
        viewer_id: "",
        ban_applied: false,
        ban_kind: null,
        ban_id: null,
        ban_label: "",
      },
    ];
    expect(rerollBanChipLabel(items[0]!)).toBe("Ban · ouvrir × porte · COD");
    expect(rerollBanChipLabel(items[1]!)).toBeNull();
    expect(rerollOutcomeLabel(items[0]!)).toBe("Rerolled");
    expect(rerollOutcomeLabel(items[1]!)).toBe("Retry cap");
    expect(filterRerollCatalogItems(items, { q: "", verb: "être", reason: "" })).toHaveLength(1);
    expect(filterRerollCatalogItems(items, { q: "porte", verb: "", reason: "" })[0]?.id).toBe("a");
    expect(rerollCatalogFacets(items).verbs).toEqual(["ouvrir", "être"].sort((a, b) =>
      a.localeCompare(b, "fr")
    ));
  });

  it("invokes onDeniedAttempt when the gate denies", async () => {
    const denied: Array<{ reason: string; willReroll: boolean }> = [];
    const result = await runNaturalFrenchGateLoop({
      generate: async () => ({ ok: true }),
      judge: async () => ({ decision: "deny" as const, reason: "forced_pattern" }),
      maxAttempts: 2,
      forceDenies: 0,
      qaDenyPauseMs: 0,
      log: () => undefined,
      onDeniedAttempt: ({ entry, willReroll }) => {
        denied.push({ reason: entry.reason, willReroll });
      },
    });
    expect(result.outcome).toBe("retry_cap");
    expect(denied).toEqual([
      { reason: "forced_pattern", willReroll: true },
      { reason: "forced_pattern", willReroll: false },
    ]);
  });


  it("tracks generation outcomes and builds a reroll error-rate timeline", () => {
    recordGenerationOutcome({ outcome: "approve", attempts: 1, llmProvider: "gemini", verb: "avoir" });
    recordGenerationOutcome({ outcome: "approve", attempts: 3, llmProvider: "gemini", verb: "être" });
    recordGenerationOutcome({ outcome: "catalog_fallback", attempts: 3, llmProvider: "catalog", verb: "aller" });
    const rows = listGenerationOutcomes(10);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    const summary = rerollHealthSummary(rows.slice(0, 3));
    expect(summary.total).toBe(3);
    expect(summary.first_pass).toBe(1);
    expect(summary.reroll_required).toBe(2);
    expect(summary.fallback_or_cap).toBe(1);
    const timeline = buildRerollHealthTimeline(rows.slice(0, 3));
    expect(timeline.length).toBeGreaterThanOrEqual(1);
    expect(timeline.at(-1)?.error_rate_pct).toBeGreaterThanOrEqual(0);
  });

  it("limits generation health metrics to the most recent N rolls", () => {
    expect(parseRerollHealthRecentLimit("")).toBeNull();
    expect(parseRerollHealthRecentLimit("  ")).toBeNull();
    expect(parseRerollHealthRecentLimit("abc")).toBeNull();
    expect(parseRerollHealthRecentLimit("0")).toBeNull();
    expect(parseRerollHealthRecentLimit("-3")).toBeNull();
    expect(parseRerollHealthRecentLimit("200")).toBe(200);
    expect(parseRerollHealthRecentLimit("99999")).toBe(5000);

    const older = {
      id: "old",
      created_at: "2026-01-01T00:00:00.000Z",
      viewer_id: "",
      outcome: "approve" as const,
      attempts: 1,
      reroll_count: 0,
      llm_provider: "gemini",
      verb: "avoir",
    };
    const newer = {
      ...older,
      id: "new",
      created_at: "2026-06-01T00:00:00.000Z",
      outcome: "retry_cap" as const,
      attempts: 3,
      reroll_count: 2,
      verb: "être",
    };
    const recent = selectRecentGenerationOutcomes([older, newer], 1);
    expect(recent.map((r) => r.id)).toEqual(["new"]);
    expect(rerollHealthSummary(recent).reroll_required).toBe(1);
    expect(selectRecentGenerationOutcomes([older, newer], null)).toHaveLength(2);
  });

  it("persists the Generation health Latest N filter across refreshes", () => {
    expect(serializeRerollHealthRecentLimitRaw("200")).toBe("200");
    expect(serializeRerollHealthRecentLimitRaw(" 12 ")).toBe("12");
    expect(serializeRerollHealthRecentLimitRaw("")).toBe("");
    expect(serializeRerollHealthRecentLimitRaw("abc")).toBe("");
    expect(serializeRerollHealthRecentLimitRaw("99999")).toBe("5000");

    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    writeStoredRerollHealthRecentLimitRaw("200", storage);
    expect(store.get(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY)).toBe("200");
    expect(readStoredRerollHealthRecentLimitRaw(storage)).toBe("200");

    writeStoredRerollHealthRecentLimitRaw("", storage);
    expect(store.has(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY)).toBe(false);
    expect(readStoredRerollHealthRecentLimitRaw(storage)).toBe("");

    store.set(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY, "not-a-number");
    expect(readStoredRerollHealthRecentLimitRaw(storage)).toBe("");
  });

  it("wires the admin menu, page, and API", () => {
    const nav = fs.readFileSync(path.resolve(ROOT, "src/components/NavShell.tsx"), "utf8");
    const access = fs.readFileSync(path.resolve(ROOT, "src/lib/access.ts"), "utf8");
    const generate = fs.readFileSync(
      path.resolve(ROOT, "src/lib/llm/generate-drill.ts"),
      "utf8"
    );
    expect(nav).toContain('href: "/rerolls"');
    expect(nav).toContain('label: "Rerolls"');
    expect(access).toContain('"/rerolls"');
    expect(generate).toContain("recordGateReroll");
    expect(generate).toContain("onDeniedAttempt");
    expect(generate).toContain("applyPermanentBanFromGateDeny");
    expect(generate).toContain("combinationBanLabel");
    expect(generate).toContain("ban,");
    const route = fs.readFileSync(path.resolve(ROOT, "src/app/api/rerolls/route.ts"), "utf8");
    const panel = fs.readFileSync(path.resolve(ROOT, "src/components/RerollCatalogPanel.tsx"), "utf8");
    const adaptiveRoute = fs.readFileSync(
      path.resolve(ROOT, "src/app/api/rerolls/adaptive-rules/route.ts"),
      "utf8"
    );
    expect(fs.existsSync(path.resolve(ROOT, "src/app/rerolls/page.tsx"))).toBe(true);
    expect(fs.existsSync(path.resolve(ROOT, "src/app/api/rerolls/route.ts"))).toBe(true);
    expect(fs.existsSync(path.resolve(ROOT, "src/app/api/rerolls/adaptive-rules/route.ts"))).toBe(
      true
    );
    expect(generate).toContain("recordGenerationOutcome");
    expect(route).toContain("generation_summary");
    expect(route).toContain("generation_timeline");
    expect(route).toContain("generation_outcomes");
    expect(route).toContain("adaptive_rules");
    expect(panel).toContain("Generation health");
    expect(panel).toContain("data-reroll-health-recent");
    expect(panel).toContain("parseRerollHealthRecentLimit");
    expect(panel).toContain("readStoredRerollHealthRecentLimitRaw");
    expect(panel).toContain("writeStoredRerollHealthRecentLimitRaw");
    expect(panel).toContain("selectRecentGenerationOutcomes");
    expect(panel).toContain("RerollHealthChart");
    expect(panel).toContain("Reroll-required rate by sequence");
    expect(panel).not.toContain("Reroll-required rate by UTC hour");
    expect(panel).not.toContain("UTC");
    expect(panel).toContain("Adaptive constraints");
    expect(panel).toContain("No adaptive exact-pair blocks are active yet.");
    expect(panel).toContain("Clear active");
    expect(panel).toContain("Disable");
    expect(panel).toContain("/api/rerolls/adaptive-rules");
    expect(panel).toContain("rerollBanChipLabel");
    expect(panel).toContain("data-reroll-ban-chip");
    expect(panel).toContain("Permanent ban");
    expect(adaptiveRoute).toContain("clear_active");
    expect(adaptiveRoute).toContain("disableAdaptiveRollRule");
  });
});
