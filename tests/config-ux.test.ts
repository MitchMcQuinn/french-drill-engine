import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { NODE_CATEGORIES } from "@/lib/types";
import {
  adaptationAlphaToSlider,
  adaptationHighLabel,
  adaptationLowLabel,
  adaptationRateIncreaseHint,
  adaptationSliderTitle,
  adaptationValueLabel,
  ceilingCapIncreaseHint,
  ceilingHighLabel,
  ceilingLowLabel,
  ceilingSliderTitle,
  ceilingValueLabel,
  clampAdaptationAlpha,
  clampCeilingPct,
  clampFloorPct,
  CONFIG_NODE_CATEGORIES,
  configLexiconHandoff,
  configPageBlurb,
  floorBaselineIncreaseHint,
  floorHighLabel,
  floorLowLabel,
  floorSliderTitle,
  floorValueLabel,
  GUARDRAIL_RANGES,
  guardrailsRangeBlurb,
  LEXICON_NODE_CATEGORIES,
  lexiconPageBlurb,
  sliderToAdaptationAlpha,
} from "@/lib/config-ux";

const PANEL = path.resolve(process.cwd(), "src/components/ConfigPanel.tsx");
const CONFIG_ROUTE = path.resolve(process.cwd(), "src/app/api/config/route.ts");

describe("Adaptive guardrail increase hints", () => {
  it("explains each slider in layman's increase-this-value terms", () => {
    expect(floorBaselineIncreaseHint()).toMatch(/^Increase this value if you want to /);
    expect(ceilingCapIncreaseHint()).toMatch(/^Increase this value if you want to /);
    expect(adaptationRateIncreaseHint()).toMatch(/^Increase this value if you want to /);
    expect(floorBaselineIncreaseHint()).toMatch(/already know|drop out/i);
    expect(ceilingCapIncreaseHint()).toMatch(/keep missing/i);
    expect(adaptationRateIncreaseHint()).toMatch(/faster|shift/i);
  });

  it("wires the three hints under the Adaptive Guardrails sliders", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    expect(src).toContain("floorBaselineIncreaseHint()");
    expect(src).toContain("ceilingCapIncreaseHint()");
    expect(src).toContain("adaptationRateIncreaseHint()");
    expect(src).toContain('data-config-guardrail-hint="floor"');
    expect(src).toContain('data-config-guardrail-hint="ceiling"');
    expect(src).toContain('data-config-guardrail-hint="adaptation"');
  });
});

describe("Guardrail sliders use a usable band, not 0–100", () => {
  it("keeps floor, ceiling, and speed in non-overlapping pedagogic ranges", () => {
    expect(GUARDRAIL_RANGES.floorPct).toEqual({ min: 1, max: 20, step: 1, default: 5 });
    expect(GUARDRAIL_RANGES.ceilingPct).toEqual({ min: 25, max: 75, step: 5, default: 40 });
    expect(GUARDRAIL_RANGES.adaptationPct).toEqual({ min: 10, max: 70, step: 5, default: 35 });
    expect(GUARDRAIL_RANGES.floorPct.max).toBeLessThan(GUARDRAIL_RANGES.ceilingPct.min);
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

  it("labels the sliders in outcomes, not Greek letters", () => {
    expect(floorSliderTitle()).toMatch(/known topics/i);
    expect(ceilingSliderTitle()).toMatch(/weak topics/i);
    expect(adaptationSliderTitle()).toMatch(/how fast the mix changes/i);
    expect(floorValueLabel(5)).toBe("at least 5%");
    expect(ceilingValueLabel(40)).toBe("at most 40%");
    expect(adaptationValueLabel(0.35)).toBe("Medium · 35");
    expect(floorLowLabel()).toMatch(/rarely review/i);
    expect(floorHighLabel()).toMatch(/keep reviewing/i);
    expect(ceilingLowLabel()).toMatch(/spread/i);
    expect(ceilingHighLabel()).toMatch(/miss/i);
    expect(adaptationLowLabel()).toBe("Slow");
    expect(adaptationHighLabel()).toBe("Fast");
    expect(guardrailsRangeBlurb()).toMatch(/not 0–100%/i);
  });

  it("wires endpoint labels, the range blurb, and drops α from Config", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    const dash = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx"),
      "utf8"
    );
    expect(src).toContain("floorSliderTitle()");
    expect(src).toContain("ceilingSliderTitle()");
    expect(src).toContain("adaptationSliderTitle()");
    expect(src).toContain('data-config-guardrail-ends="floor"');
    expect(src).toContain('data-config-guardrail-ends="ceiling"');
    expect(src).toContain('data-config-guardrail-ends="adaptation"');
    expect(src).toContain("data-config-guardrail-range-blurb");
    expect(src).not.toContain("Adaptation Rate");
    expect(src).not.toContain("(α)");
    expect(dash).not.toContain("α=");
    expect(dash).toContain("adaptationValueLabel");
  });
});

describe("Config uses the full grammar graph", () => {
  it("says the full grammar graph is always in rotation", () => {
    expect(configPageBlurb()).toMatch(/full grammar graph/i);
    expect(configPageBlurb()).toMatch(/adapts/i);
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
    expect(configLexiconHandoff()).toMatch(/verbs, determiners/i);
    expect(lexiconPageBlurb()).toMatch(/clause forms and tenses are on Config/i);
  });

  it("drops the duplicate tabs from each page", () => {
    const config = fs.readFileSync(PANEL, "utf8");
    const lexicon = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/LexiconManager.tsx"),
      "utf8"
    );
    expect(config).not.toMatch(/key:\s*"verb"/);
    expect(config).not.toMatch(/key:\s*"determiner"/);
    expect(config).toContain("configLexiconHandoff()");
    expect(config).toContain('href="/lexicon"');
    expect(lexicon).not.toContain('id: "clause_form"');
    expect(lexicon).not.toContain('id: "tense_mood"');
    expect(lexicon).toContain("lexiconPageBlurb()");
    expect(lexicon).toContain('href="/config"');
    expect(lexicon).not.toContain("Grammar &amp; Lexicon Manager");
  });

  it("lists je, elle, and on as Config subjects", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    expect(src).toContain("sortConfigSubjectNodes");
    expect(src).toMatch(/je, tu, il, elle, on/);
  });
});
