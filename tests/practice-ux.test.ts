import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  PRACTICE_ACCENT_BAR_MD_MIN_WIDTH,
  PRACTICE_ACCENT_BAR_VISIBILITY_CLASS,
  PRACTICE_INPUT_AUTOCAPITALIZE,
  PRACTICE_INPUT_AUTOCOMPLETE,
  PRACTICE_INPUT_AUTOCORRECT,
  createPracticeFieldNonce,
  practiceLineFieldName,
  practiceLinePredictiveTextProps,
  promptScrollIntoViewOptions,
  resetPracticeChromeOnNext,
  shouldShowPracticeAccentBar,
} from "@/lib/practice-ux";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");

describe("Practice UX chrome", () => {
  it("turns Chrome autocomplete off", () => {
    expect(PRACTICE_INPUT_AUTOCOMPLETE).toBe("off");
  });

  it("turns autocapitalize and autocorrect off", () => {
    expect(PRACTICE_INPUT_AUTOCAPITALIZE).toBe("none");
    expect(PRACTICE_INPUT_AUTOCORRECT).toBe("off");
  });

  it("uses a unique name per mount so Chrome cannot replay previous entries", () => {
    const nonce = createPracticeFieldNonce();
    expect(nonce.length).toBeGreaterThan(7);
    expect(practiceLineFieldName(1, nonce)).toBe(`fd-l1-${nonce}`);
    expect(practiceLineFieldName(2, nonce)).not.toBe(practiceLineFieldName(1, nonce));
    const props = practiceLinePredictiveTextProps(1, nonce);
    expect(props.autoComplete).toBe("off");
    expect(props.autoCapitalize).toBe("none");
    expect(props.autoCorrect).toBe("off");
    expect(props.spellCheck).toBe(false);
    expect(props.name).toBe(`fd-l1-${nonce}`);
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
    expect(src).toContain("practiceLinePredictiveTextProps");
    expect(src).not.toMatch(/autoCapitalize="sentences"/);
    expect(src).toContain("resetPracticeChromeOnNext");
    expect(src).toContain("setShowBreakdown(chrome.showBreakdown)");
    expect(src).toContain("scrollIntoView(promptScrollIntoViewOptions())");
    expect(src).toContain("promptAnchorRef");
    expect(src).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
  });

  it("never shows the Practice accent bar on a 390 mobile viewport", () => {
    expect(PRACTICE_ACCENT_BAR_MD_MIN_WIDTH).toBe(768);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 390, hoverNoneAndCoarsePointer: false })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 390, hoverNoneAndCoarsePointer: true })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 767, hoverNoneAndCoarsePointer: false })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 1280, hoverNoneAndCoarsePointer: true })
    ).toBe(false);
    expect(
      shouldShowPracticeAccentBar({ viewportWidth: 1280, hoverNoneAndCoarsePointer: false })
    ).toBe(true);
  });

  it("keeps the accent bar CSS hidden below md and on coarse pointers", () => {
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("hidden");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("md:block");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain(
      "[@media(hover:none)_and_(pointer:coarse)]:hidden!"
    );
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
  });
});
