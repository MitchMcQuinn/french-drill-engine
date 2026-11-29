import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  PRACTICE_INPUT_AUTOCOMPLETE,
  promptScrollIntoViewOptions,
  resetPracticeChromeOnNext,
} from "@/lib/practice-ux";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

describe("Practice UX chrome", () => {
  it("turns Chrome autocomplete off", () => {
    expect(PRACTICE_INPUT_AUTOCOMPLETE).toBe("off");
  });

  it("collapses Hint and Grammar Breakdown on Next", () => {
    expect(resetPracticeChromeOnNext()).toEqual({
      showHint: false,
      showBreakdown: false,
    });
  });

  it("scrolls the new prompt to the start of the viewport", () => {
    expect(promptScrollIntoViewOptions()).toEqual({
      behavior: "smooth",
      block: "start",
    });
  });

  it("wires autocomplete, collapse, and scroll into DrillWorkspace", () => {
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("autoComplete={PRACTICE_INPUT_AUTOCOMPLETE}");
    expect(src).toContain("resetPracticeChromeOnNext");
    expect(src).toContain("setShowBreakdown(chrome.showBreakdown)");
    expect(src).toContain("scrollIntoView(promptScrollIntoViewOptions())");
    expect(src).toContain("promptAnchorRef");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });
});
