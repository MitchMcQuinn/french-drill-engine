import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  isRollTreeWaitTerminalIndex,
  nextRollTreeWaitIndex,
  ROLL_TREE_WAIT_DECISIONS,
  rollTreeWaitDecisionAt,
} from "../src/lib/roll-tree-wait";

const ROOT = process.cwd();

describe("roll tree wait animation", () => {
  it("advances without repeating and holds on refining", () => {
    expect(ROLL_TREE_WAIT_DECISIONS.length).toBeGreaterThan(5);
    expect(rollTreeWaitDecisionAt(0)).toBe("Generating new exercise…");
    expect(ROLL_TREE_WAIT_DECISIONS.at(-1)).toBe("Refining the exercise…");
    expect(ROLL_TREE_WAIT_DECISIONS.some((d) => /tense\/mood/i.test(d))).toBe(true);
    expect(ROLL_TREE_WAIT_DECISIONS.some((d) => /Julien|Marie|«/.test(d))).toBe(false);
    expect(nextRollTreeWaitIndex(0, ROLL_TREE_WAIT_DECISIONS.length)).toBe(1);
    const last = ROLL_TREE_WAIT_DECISIONS.length - 1;
    expect(nextRollTreeWaitIndex(last, ROLL_TREE_WAIT_DECISIONS.length)).toBe(last);
    expect(isRollTreeWaitTerminalIndex(last)).toBe(true);
    expect(isRollTreeWaitTerminalIndex(0)).toBe(false);
  });

  it("keeps the spinner and puts decision text under it on Practice generate", () => {
    const workspace = fs.readFileSync(
      path.resolve(ROOT, "src/components/DrillWorkspace.tsx"),
      "utf8"
    );
    const anim = fs.readFileSync(
      path.resolve(ROOT, "src/components/RollTreeWaitAnimation.tsx"),
      "utf8"
    );
    expect(workspace).toContain("RollTreeWaitAnimation");
    expect(anim).toContain("LoadingArrows");
    expect(anim).toContain("data-practice-roll-tree-wait");
    expect(anim).toContain("data-roll-tree-insight");
    expect(anim).toContain("data-roll-tree-terminal");
    expect(anim).toContain("isRollTreeWaitTerminalIndex");
    expect(anim).not.toContain("data-roll-tree-pipeline");
  });
});
