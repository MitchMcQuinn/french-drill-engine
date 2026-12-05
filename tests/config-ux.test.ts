import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { NODE_CATEGORIES } from "@/lib/types";
import {
  addVocabularyPageBlurb,
  adaptationAlphaToSlider,
  adaptationLevelFromAlpha,
  adaptationRateIncreaseHint,
  adaptationSliderTitle,
  adaptationValueLabel,
  alphaFromAdaptationLevel,
  ceilingCapIncreaseHint,
  ceilingLevelFromPct,
  ceilingSliderTitle,
  ceilingValueLabel,
  clampAdaptationAlpha,
  clampCeilingPct,
  clampFloorPct,
  CONFIG_NODE_CATEGORIES,
  configPageBlurb,
  floorBaselineIncreaseHint,
  floorLevelFromPct,
  floorSliderTitle,
  floorValueLabel,
  GRAMMAR_CATEGORY_OPTIONS,
  GUARDRAIL_LEVEL_VALUES,
  GUARDRAIL_LEVELS,
  GUARDRAIL_RANGES,
  guardrailsPageBlurb,
  guardrailsRangeBlurb,
  LEXICON_NODE_CATEGORIES,
  lexiconPageBlurb,
  pctFromCeilingLevel,
  pctFromFloorLevel,
  sliderToAdaptationAlpha,
} from "@/lib/config-ux";

const PANEL = path.resolve(process.cwd(), "src/components/ConfigPanel.tsx");
const GUARDRAILS = path.resolve(process.cwd(), "src/components/GuardrailsPanel.tsx");
const NAV = path.resolve(process.cwd(), "src/components/NavShell.tsx");
const CONFIG_ROUTE = path.resolve(process.cwd(), "src/app/api/config/route.ts");

describe("Adaptive guardrail increase hints", () => {
  it("explains each control as Low, Medium, or High", () => {
    expect(floorBaselineIncreaseHint()).toMatch(/^Choose High if you want /);
    expect(ceilingCapIncreaseHint()).toMatch(/^Choose High if you want /);
    expect(adaptationRateIncreaseHint()).toMatch(/^Choose High if you want /);
    expect(floorBaselineIncreaseHint()).toMatch(/already know|drop out/i);
    expect(ceilingCapIncreaseHint()).toMatch(/keep missing/i);
    expect(adaptationRateIncreaseHint()).toMatch(/faster|shift/i);
  });

  it("wires the three hints under the Adaptive Guardrails controls", () => {
    const src = fs.readFileSync(GUARDRAILS, "utf8");
    const grammar = fs.readFileSync(PANEL, "utf8");
    expect(src).toContain("floorBaselineIncreaseHint()");
    expect(src).toContain("ceilingCapIncreaseHint()");
    expect(src).toContain("adaptationRateIncreaseHint()");
    expect(src).toContain('data-config-guardrail-hint="floor"');
    expect(src).toContain('data-config-guardrail-hint="ceiling"');
    expect(src).toContain('data-config-guardrail-hint="adaptation"');
    expect(grammar).not.toContain("Adaptive Guardrails");
    expect(grammar).not.toContain("floorBaselineIncreaseHint");
    expect(src).not.toContain("Open Grammar");
    expect(src).not.toContain("guardrailsGrammarHandoff");
    expect(src).not.toContain('href="/config"');
  });
});

describe("Guardrails use Low, Medium, and High instead of percentages", () => {
  it("maps each control to three canonical stored values", () => {
    expect(GUARDRAIL_LEVELS).toEqual(["low", "medium", "high"]);
    expect(GUARDRAIL_LEVEL_VALUES.floorPct).toEqual({ low: 1, medium: 5, high: 20 });
    expect(GUARDRAIL_LEVEL_VALUES.ceilingPct).toEqual({ low: 25, medium: 40, high: 75 });
    expect(GUARDRAIL_LEVEL_VALUES.adaptationPct).toEqual({ low: 10, medium: 35, high: 70 });
    expect(GUARDRAIL_RANGES.floorPct.max).toBeLessThan(GUARDRAIL_RANGES.ceilingPct.min);
    expect(pctFromFloorLevel("medium")).toBe(5);
    expect(pctFromCeilingLevel("high")).toBe(75);
    expect(alphaFromAdaptationLevel("low")).toBe(0.1);
    expect(floorLevelFromPct(7)).toBe("medium");
    expect(ceilingLevelFromPct(30)).toBe("low");
    expect(adaptationLevelFromAlpha(0.6)).toBe("high");
  });

  it("clamps saved values into that band", () => {
    expect(clampFloorPct(0)).toBe(1);
    expect(clampFloorPct(50)).toBe(20);
    expect(clampCeilingPct(10, 5)).toBe(25);
    expect(clampCeilingPct(90, 5)).toBe(75);
    expect(clampAdaptationAlpha(0)).toBe(0.1);
    expect(clampAdaptationAlpha(1)).toBe(0.7);
    expect(clampAdaptationAlpha(0.35)).toBe(0.35);
    expect(sliderToAdaptationAlpha(35)).toBe(0.35);
    expect(adaptationAlphaToSlider(0.35)).toBe(35);
  });

  it("labels the controls as Low, Medium, or High, not percentages", () => {
    expect(floorSliderTitle()).toMatch(/known topics/i);
    expect(ceilingSliderTitle()).toMatch(/weak topics/i);
    expect(adaptationSliderTitle()).toMatch(/how fast the mix changes/i);
    expect(floorValueLabel(5)).toBe("Medium");
    expect(ceilingValueLabel(40)).toBe("Medium");
    expect(adaptationValueLabel(0.35)).toBe("Medium");
    expect(floorValueLabel(1)).toBe("Low");
    expect(ceilingValueLabel(75)).toBe("High");
    expect(adaptationValueLabel(0.7)).toBe("High");
    expect(guardrailsRangeBlurb()).not.toMatch(/%/);
    expect(guardrailsPageBlurb()).toMatch(/Low, Medium, or High/);
  });

  it("wires Low/Medium/High pickers and hides percentages from Guardrails and Analytics", () => {
    const src = fs.readFileSync(GUARDRAILS, "utf8");
    const dash = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx"),
      "utf8"
    );
    expect(src).toContain("floorSliderTitle()");
    expect(src).toContain("ceilingSliderTitle()");
    expect(src).toContain("adaptationSliderTitle()");
    expect(src).toContain("data-config-guardrail-levels={name}");
    expect(src).toContain('name="floor"');
    expect(src).toContain('name="ceiling"');
    expect(src).toContain('name="adaptation"');
    expect(src).toContain("data-config-guardrail-range-blurb");
    expect(src).not.toContain("type=\"range\"");
    expect(src).not.toContain("%");
    expect(src).not.toContain("Adaptation Rate");
    expect(src).not.toContain("(α)");
    expect(dash).not.toContain("α=");
    expect(dash).not.toContain("dynamic_floor_pct}%");
    expect(dash).not.toContain("floorValueLabel");
    expect(dash).not.toContain("ceilingValueLabel");
    expect(dash).not.toContain("adaptationValueLabel");
  });
});

describe("Grammar uses the full grammar graph", () => {
  it("says Practice only uses what you enable", () => {
    expect(configPageBlurb()).toMatch(/clause forms, tenses, frames/i);
    expect(configPageBlurb()).toMatch(/enable/i);
    expect(guardrailsPageBlurb()).toMatch(/already know|miss/i);
  });

  it("removes Core Compound, Full Grammar, and Static Mode from Config", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    const route = fs.readFileSync(CONFIG_ROUTE, "utf8");
    const nav = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/NavShell.tsx"),
      "utf8"
    );
    expect(src).toContain("configPageBlurb()");
    expect(src).not.toContain("Core Compound");
    expect(src).not.toContain("Full Grammar");
    expect(src).not.toContain("apply_phase_preset");
    expect(src).not.toContain("curriculumSectionTitle");
    expect(src).not.toContain("Static Mode");
    expect(route).not.toContain("apply_phase_preset");
    expect(route).not.toContain("applyPhasePreset");
    expect(nav).not.toContain("Static");
    expect(nav).not.toContain("Dynamic");
  });
});

describe("Config and Lexicon split grammar vs vocabulary", () => {
  it("gives every node category exactly one home", () => {
    const overlap = CONFIG_NODE_CATEGORIES.filter((c) =>
      LEXICON_NODE_CATEGORIES.includes(c)
    );
    expect(overlap).toEqual([]);
    expect([...CONFIG_NODE_CATEGORIES, ...LEXICON_NODE_CATEGORIES].sort()).toEqual(
      [...NODE_CATEGORIES].sort()
    );
  });

  it("keeps verbs and determiners on Lexicon, not Config", () => {
    expect(LEXICON_NODE_CATEGORIES).toEqual(
      expect.arrayContaining(["verb", "determiner", "noun"])
    );
    expect(CONFIG_NODE_CATEGORIES).not.toContain("verb");
    expect(CONFIG_NODE_CATEGORIES).not.toContain("determiner");
    expect(lexiconPageBlurb()).toMatch(/turn vocabulary on or off/i);
    expect(lexiconPageBlurb()).not.toMatch(/grammar/i);
    expect(lexiconPageBlurb()).not.toMatch(/add custom/i);
    expect(addVocabularyPageBlurb()).toMatch(/shared lexicon/i);
  });

  it("drops the duplicate tabs from each page", () => {
    const config = fs.readFileSync(PANEL, "utf8");
    const lexicon = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/LexiconManager.tsx"),
      "utf8"
    );
    expect(config).not.toMatch(/key:\s*"verb"/);
    expect(config).not.toMatch(/key:\s*"determiner"/);
    expect(config).not.toContain("Open Lexicon");
    expect(config).not.toContain("Open Guardrails");
    expect(config).not.toContain('href="/lexicon"');
    expect(config).not.toContain('href="/guardrails"');
    expect(lexicon).not.toContain('id: "clause_form"');
    expect(lexicon).not.toContain('id: "tense_mood"');
    expect(lexicon).toContain("lexiconPageBlurb()");
    expect(lexicon).not.toContain('href="/config"');
    expect(lexicon).not.toContain("Open Grammar");
    expect(lexicon).not.toContain("Open Config");
    expect(lexicon).not.toContain("Grammar &amp; Lexicon Manager");
    expect(lexicon).not.toContain("Add Custom Vocabulary");
    expect(lexicon).not.toContain("/api/lexicon/autotag");
  });

  it("lists je, elle, and on as Grammar subjects", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    const subjects = GRAMMAR_CATEGORY_OPTIONS.find((c) => c.key === "subject");
    expect(src).toContain("sortConfigSubjectNodes");
    expect(subjects?.purpose).toMatch(/je, tu, il, elle, on/);
  });

  it("shows a one-line purpose for each grammar option", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    expect(GRAMMAR_CATEGORY_OPTIONS.map((c) => c.key)).toEqual([
      "clause_form",
      "tense_mood",
      "syntactic_frame",
      "subject",
      "mechanic",
    ]);
    expect(src).toContain("data-grammar-category={cat.key}");
    expect(src).toContain("data-grammar-category-purpose={activeCat}");
    expect(src).toContain("overflow-x-auto");
    expect(src).not.toContain("grid sm:grid-cols-2");
    for (const option of GRAMMAR_CATEGORY_OPTIONS) {
      expect(option.purpose.length).toBeGreaterThan(24);
      expect(option.purpose).not.toMatch(/\n/);
    }
    const tenses = GRAMMAR_CATEGORY_OPTIONS.find((c) => c.key === "tense_mood");
    expect(tenses?.purpose).toMatch(/présent de l'indicatif/i);
    expect(tenses?.purpose).toMatch(/futur proche/i);
    const mechanics = GRAMMAR_CATEGORY_OPTIONS.find((c) => c.key === "mechanic");
    expect(mechanics?.label).toBe("Mechanics");
  });

  it("puts Guardrails in the hamburger as its own item, and relabels Config to Grammar", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    expect(nav).toContain('href: "/config"');
    expect(nav).toContain('label: "Grammar"');
    expect(nav).toContain('href: "/guardrails"');
    expect(nav).toContain('label: "Guardrails"');
    expect(nav).not.toContain('label: "Config"');
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/guardrails/page.tsx"))).toBe(
      true
    );
  });

  it("puts Practice Log in the hamburger as its own item", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    expect(nav).toContain('href: "/practice-log"');
    expect(nav).toContain('label: "Practice Log"');
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/practice-log/page.tsx"))).toBe(
      true
    );
  });

  it("puts Add Vocabulary in the hamburger for super admins only", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    const vocab = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/AddVocabularyPanel.tsx"),
      "utf8"
    );
    expect(nav).toContain('href: "/vocabulary"');
    expect(nav).toContain('label: "Add Vocabulary"');
    expect(nav).toContain('minRole: "super_admin"');
    expect(nav).toContain('group: "super_admin"');
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/vocabulary/page.tsx"))).toBe(
      true
    );
    expect(vocab).toContain("Add Custom Vocabulary");
    expect(vocab).toContain("/api/lexicon/autotag");
    expect(vocab).toContain('me.role === "super_admin"');
  });

  it("puts Combination bans in a Super admin menu section", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    expect(nav).toContain('href: "/bans"');
    expect(nav).toContain('label: "Combination bans"');
    expect(nav).toContain("data-app-menu-super-admin");
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/bans/page.tsx"))).toBe(true);
    expect(
      fs.existsSync(path.resolve(process.cwd(), "src/components/CombinationBansPanel.tsx"))
    ).toBe(true);
  });
});
