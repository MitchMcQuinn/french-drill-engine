import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  adaptationRateIncreaseHint,
  ceilingCapIncreaseHint,
  curriculumSectionBlurb,
  curriculumSectionTitle,
  floorBaselineIncreaseHint,
} from "@/lib/config-ux";

const PANEL = path.resolve(process.cwd(), "src/components/ConfigPanel.tsx");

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

describe("Config drops Static Mode", () => {
  it("explains that practice is always adaptive", () => {
    expect(curriculumSectionTitle()).toBe("Curriculum");
    expect(curriculumSectionBlurb()).toMatch(/always adapts/i);
  });

  it("removes the Static / Dynamic mode switch from Config", () => {
    const src = fs.readFileSync(PANEL, "utf8");
    const nav = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/NavShell.tsx"),
      "utf8"
    );
    expect(src).toContain("curriculumSectionTitle()");
    expect(src).toContain("curriculumSectionBlurb()");
    expect(src).not.toContain("Static Mode");
    expect(src).not.toContain("Switched to Static Mode");
    expect(src).not.toContain('patchConfig({ mode: "static" }');
    expect(src).not.toContain('patchConfig({ mode: "dynamic" }');
    expect(nav).not.toContain("Static");
    expect(nav).not.toContain("Dynamic");
  });
});
