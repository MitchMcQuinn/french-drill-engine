import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  adaptationRateIncreaseHint,
  ceilingCapIncreaseHint,
  configPageBlurb,
  floorBaselineIncreaseHint,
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
