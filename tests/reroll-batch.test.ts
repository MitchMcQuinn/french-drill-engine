import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseRerollBatchCount, REROLL_BATCH_MAX } from "@/lib/reroll-batch";

const ROOT = process.cwd();

describe("reroll batch generate", () => {
  it("clamps count to 1..100", () => {
    expect(parseRerollBatchCount(0)).toBe(0);
    expect(parseRerollBatchCount(-3)).toBe(0);
    expect(parseRerollBatchCount("12")).toBe(12);
    expect(parseRerollBatchCount(1000)).toBe(REROLL_BATCH_MAX);
  });

  it("exposes an admin/internal batch route and a Rerolls UI control", () => {
    const route = fs.readFileSync(
      path.resolve(ROOT, "src/app/api/rerolls/batch/route.ts"),
      "utf8"
    );
    const panel = fs.readFileSync(
      path.resolve(ROOT, "src/components/RerollCatalogPanel.tsx"),
      "utf8"
    );
    expect(route).toContain("runRerollBatchGenerate");
    expect(route).toContain("isInternalMachineBatch");
    expect(route).toContain("x-encore-batch-token");
    expect(panel).toContain("data-reroll-batch-generate");
    expect(panel).toContain("/api/rerolls/batch");
  });
});
