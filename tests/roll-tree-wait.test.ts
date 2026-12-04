import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_PHASES,
  rollTreeWaitPhaseAt,
} from "../src/lib/roll-tree-wait";

const ROOT = process.cwd();

describe("roll tree wait animation", () => {
  it("walks the six dice stages plus lookahead and compose", () => {
    expect(ROLL_TREE_WAIT_PHASES.map((p) => p.id)).toEqual([
      "lookahead",
      "clause",
      "tense",
      "frame",
      "verb",
      "complement",
      "subject",
      "compose",
    ]);
    expect(rollTreeWaitPhaseAt(0).label).toBe("Lookahead");
    expect(rollTreeWaitPhaseAt(1).insight.toLowerCase()).toMatch(/clause/);
    expect(nextRollTreeWaitIndex(7, 8)).toBe(0);
    expect(nextRollTreeWaitIndex(0, 8)).toBe(1);
  });

  it("wires the wait UI into Practice generate skeleton", () => {
    const workspace = fs.readFileSync(
      path.resolve(ROOT, "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const anim = fs.readFileSync(
      path.resolve(ROOT, "src/components/RollTreeWaitAnimation.tsx"),
      "utf8"
    );
    const css = fs.readFileSync(path.resolve(ROOT, "src/app/globals.css"), "utf8");
    expect(workspace).toContain("RollTreeWaitAnimation");
    expect(workspace).toContain("data-practice-generating");
    expect(anim).toContain("data-practice-roll-tree-wait");
    expect(anim).toContain("data-roll-tree-pipeline");
    expect(anim).toContain("data-roll-tree-svg");
    expect(css).toContain("roll-tree-wait-bar");
    expect(css).toContain("roll-tree-chip-active");
  });
});
