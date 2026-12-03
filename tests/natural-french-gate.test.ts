import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import {
  NATURAL_FRENCH_GATE_MAX_ATTEMPTS,
  NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION,
  judgeNaturalFrench,
  parseForceNaturalGateDenies,
  runNaturalFrenchGateLoop,
} from "@/lib/llm/natural-french-gate";
import {
  PRACTICE_ACCENT_BAR_VISIBILITY_CLASS,
  practiceStreakAfterGradedAttempt,
  practiceStreakAfterSkippedOrRegenerated,
} from "@/lib/practice-ux";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const WORKSPACE = path.resolve(process.cwd(), "src/components/DrillWorkspace.tsx");
const GENERATE_ROUTE = path.resolve(process.cwd(), "src/app/api/drill/generate/route.ts");
const GRADE_ROUTE = path.resolve(process.cwd(), "src/app/api/drill/grade/route.ts");
const GATE = path.resolve(process.cwd(), "src/lib/llm/natural-french-gate.ts");
const GENERATE_DRILL = path.resolve(process.cwd(), "src/lib/llm/generate-drill.ts");
const FILTER = path.resolve(process.cwd(), "src/lib/llm/naturalness-filter.ts");

function drill(id: string) {
  return {
    prompt: {
      line1_prompt: `${id} ______ de l'escalier.`,
      expected_line1_canonical: `${id} est descendu de l'escalier.`,
      expected_line2_canonical: `${id} en est descendu.`,
    },
  };
}

type GateDrill = ReturnType<typeof drill>;

describe("Natural French approve/deny gate", () => {
  it("caps retries and never loops unbounded", () => {
    expect(NATURAL_FRENCH_GATE_MAX_ATTEMPTS).toBe(3);
    expect(NATURAL_FRENCH_GATE_MAX_ATTEMPTS).toBeLessThanOrEqual(5);
  });

  it("is an approve/deny quality gate, not a grammar-rule rewrite", () => {
    expect(NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION).toMatch(/APPROVE or DENY/);
    expect(NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION).toMatch(/Do not rewrite/);
    expect(NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION).toMatch(/logically coherent/);
    expect(NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION).not.toMatch(/Return the repaired/);
    const gateSrc = fs.readFileSync(GATE, "utf8");
    expect(gateSrc).not.toMatch(/line1_prompt: rewritten/);
    expect(gateSrc).toContain("decision");
    expect(gateSrc).toContain("deny");
    const filterSrc = fs.readFileSync(FILTER, "utf8");
    expect(filterSrc).toContain("applyNaturalnessCheck");
    expect(filterSrc).toContain("Repair this drill");
  });

  it("returns the first approved drill and logs the reason", async () => {
    const generate = vi.fn(async () => drill("Marie"));
    const judge = vi.fn(async () => ({
      decision: "approve" as const,
      reason: "natural and coherent",
    }));
    const log = vi.fn();

    const result = await runNaturalFrenchGateLoop({
      generate,
      judge,
      log,
      qaDenyPauseMs: 0,
    });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(judge).toHaveBeenCalledTimes(1);
    expect(result.outcome).toBe("approve");
    expect(result.attempts).toBe(1);
    expect(result.payload.prompt.line1_prompt).toContain("Marie");
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        attempt: 1,
        decision: "approve",
        reason: "natural and coherent",
      })
    );
  });

  it("silently regenerates on deny and never returns the denied payload", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(drill("DENIED"))
      .mockResolvedValueOnce(drill("Claire"));
    const judge = vi
      .fn()
      .mockResolvedValueOnce({ decision: "deny", reason: "unidiomatic locative" })
      .mockResolvedValueOnce({ decision: "approve", reason: "sounds like French" });
    const log = vi.fn();

    const result = await runNaturalFrenchGateLoop({
      generate,
      judge,
      log,
      qaDenyPauseMs: 0,
    });

    expect(generate).toHaveBeenCalledTimes(2);
    expect(result.outcome).toBe("approve");
    expect(result.attempts).toBe(2);
    expect(result.payload.prompt.line1_prompt).toContain("Claire");
    expect(result.payload.prompt.line1_prompt).not.toContain("DENIED");
    expect(log.mock.calls[0][0]).toMatchObject({
      decision: "deny",
      reason: "unidiomatic locative",
      line1_prompt: expect.stringContaining("DENIED"),
    });
    expect(log.mock.calls[1][0]).toMatchObject({ decision: "approve" });
  });

  it("stops at the retry cap and serves the last drill with logged reasons", async () => {
    const generate = vi
      .fn(async (): Promise<GateDrill> => drill("C"))
      .mockResolvedValueOnce(drill("A"))
      .mockResolvedValueOnce(drill("B"))
      .mockResolvedValueOnce(drill("C"));
    const judge = vi.fn(async () => ({ decision: "deny" as const, reason: "calqued" }));
    const log = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await runNaturalFrenchGateLoop({
      generate,
      judge,
      log,
      qaDenyPauseMs: 0,
    });

    expect(generate).toHaveBeenCalledTimes(NATURAL_FRENCH_GATE_MAX_ATTEMPTS);
    expect(judge).toHaveBeenCalledTimes(NATURAL_FRENCH_GATE_MAX_ATTEMPTS);
    expect(result.outcome).toBe("retry_cap");
    expect(result.attempts).toBe(3);
    expect(result.payload.prompt.line1_prompt).toContain("C");
    expect(result.logs.map((entry) => entry.reason)).toEqual(["calqued", "calqued", "calqued"]);
    expect(warn).toHaveBeenCalledWith(
      "[natural-french-gate] retry cap reached, serving last drill",
      expect.objectContaining({ attempts: 3 })
    );
    warn.mockRestore();
  });

  it("honors forced denies without calling the judge, then approves", async () => {
    const generate = vi
      .fn(async (): Promise<GateDrill> => drill("keep"))
      .mockResolvedValueOnce(drill("skip-1"))
      .mockResolvedValueOnce(drill("keep"));
    const judge = vi.fn(async () => ({
      decision: "approve" as const,
      reason: "natural",
    }));
    const log = vi.fn();

    const result = await runNaturalFrenchGateLoop({
      generate,
      judge,
      log,
      forceDenies: 1,
      qaDenyPauseMs: 0,
    });

    expect(generate).toHaveBeenCalledTimes(2);
    expect(judge).toHaveBeenCalledTimes(1);
    expect(result.payload.prompt.line1_prompt).toContain("keep");
    expect(result.logs[0]).toMatchObject({ decision: "deny", reason: "forced_deny" });
    expect(parseForceNaturalGateDenies("2")).toBe(2);
    expect(parseForceNaturalGateDenies("99")).toBe(NATURAL_FRENCH_GATE_MAX_ATTEMPTS);
    expect(parseForceNaturalGateDenies(undefined)).toBe(0);
  });

  it("fails open when Gemini is not configured", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const verdict = await judgeNaturalFrench(
        { line1_prompt: "x" } as PromptRenderOutput,
        { verb: { lemma: "descendre" } } as RollResult
      );
      expect(verdict.decision).toBe("approve");
      expect(verdict.reason).toBe("gemini_unconfigured");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});

describe("Streak counts graded attempts only", () => {
  it("increments on a correct grade, resets on a wrong grade, ignores skips", () => {
    expect(practiceStreakAfterGradedAttempt(0, true)).toBe(1);
    expect(practiceStreakAfterGradedAttempt(4, true)).toBe(5);
    expect(practiceStreakAfterGradedAttempt(4, false)).toBe(0);
    expect(practiceStreakAfterSkippedOrRegenerated(4)).toBe(4);
    expect(practiceStreakAfterSkippedOrRegenerated(0)).toBe(0);
  });

  it("does not change streak when generating or regenerating a drill", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    const generateRoute = fs.readFileSync(GENERATE_ROUTE, "utf8");
    const gradeRoute = fs.readFileSync(GRADE_ROUTE, "utf8");
    expect(workspace).toContain("practiceStreakAfterAttempt(");
    expect(workspace).toContain("practiceAttemptCountsForStreak(drill.llm_provider)");
    expect(workspace).not.toMatch(/setStreak\(0\)/);
    expect(workspace).not.toMatch(/setStreak\(\(\s*\)\s*=>\s*0\)/);
    const loadFn = workspace.slice(
      workspace.indexOf("const loadNextExercise"),
      workspace.indexOf("useEffect(() => {", workspace.indexOf("const loadNextExercise") + 1)
    );
    expect(loadFn).not.toContain("setStreak");
    expect(loadFn).not.toContain("practiceStreakAfterGradedAttempt");
    expect(generateRoute).not.toContain("recordDrillAttempt");
    expect(gradeRoute).toContain("recordDrillAttempt");
  });
});

describe("Generate API and Practice client keep denied drills off screen", () => {
  it("runs the post-generation gate on /api/drill/generate and omits deny logs from the JSON", () => {
    const route = fs.readFileSync(GENERATE_ROUTE, "utf8");
    const pipeline = fs.readFileSync(GENERATE_DRILL, "utf8");
    expect(pipeline).toContain("generateApprovedDrill");
    expect(pipeline).toContain("runNaturalFrenchGateLoop");
    expect(pipeline).toContain("judgeNaturalFrench");
    expect(route).toContain("generateApprovedDrill");
    expect(route).not.toContain("executeSixStageRoll");
    expect(route).toContain("gated.payload.prompt");
    expect(route).not.toContain("gated.logs");
    expect(route).not.toContain("recordDrillAttempt");
  });

  it("only paints a cloze after generate succeeds and keeps retries on the server", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(workspace).toContain('data-practice-cloze');
    expect(workspace).toContain("data-practice-streak={streak}");
    expect(workspace).toContain("data-practice-loading={loadingExercise}");
    expect(workspace).toContain("forceNaturalGateDenies");
    const loadFn = workspace.slice(
      workspace.indexOf("const loadNextExercise"),
      workspace.indexOf("useEffect(() => {", workspace.indexOf("const loadNextExercise") + 1)
    );
    expect(loadFn).toContain("setLoadingExercise(true)");
    expect(loadFn).toContain("setDrill({");
    expect(loadFn.indexOf("if (!res.ok)")).toBeLessThan(loadFn.indexOf("setDrill({"));
    expect(loadFn).not.toContain("setDrill(null)");
    expect(workspace).toContain("data-practice-generating");
    expect(workspace).toContain("data-qa-canonical-line1");
    expect(workspace).toContain("forceBody.forceNaturalGateDenies");
  });

  it("keeps the mobile accent bar hidden", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(workspace).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("hidden md:block");
    expect(workspace).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
  });
});
