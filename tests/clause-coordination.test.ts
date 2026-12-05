import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import { SYSTEM_COMBINATION_BANS } from "@/lib/combination-bans";
import { getClauseCode } from "@/lib/engine/constraints";

const ROOT = process.cwd();

describe("Coordonnée clause form removed", () => {
  it("is absent from seed, types, and system bans", () => {
    expect(SEED_NODES.some((n) => n.node_id === "clause_coordinated")).toBe(false);
    expect(
      SEED_NODES.some(
        (n) =>
          n.category === "clause_form" &&
          (n.lemma === "Coordonnée" || n.metadata.code === "coordinated")
      )
    ).toBe(false);
    expect(
      SYSTEM_COMBINATION_BANS.some(
        (ban) => ban.clause_code === "coordinated" || ban.id.includes("coordinated")
      )
    ).toBe(false);
  });

  it("is absent from generation, gate, bans UI, and grade wiring", () => {
    const generate = fs.readFileSync(path.resolve(ROOT, "src/lib/llm/generate-drill.ts"), "utf8");
    const gate = fs.readFileSync(
      path.resolve(ROOT, "src/lib/llm/natural-french-gate.ts"),
      "utf8"
    );
    const renderer = fs.readFileSync(path.resolve(ROOT, "src/lib/llm/prompt-renderer.ts"), "utf8");
    const naturalness = fs.readFileSync(
      path.resolve(ROOT, "src/lib/llm/naturalness-filter.ts"),
      "utf8"
    );
    const bansPanel = fs.readFileSync(
      path.resolve(ROOT, "src/components/CombinationBansPanel.tsx"),
      "utf8"
    );
    const grade = fs.readFileSync(path.resolve(ROOT, "src/app/api/drill/grade/route.ts"), "utf8");
    const dbIndex = fs.readFileSync(path.resolve(ROOT, "src/db/index.ts"), "utf8");
    const constraints = fs.readFileSync(
      path.resolve(ROOT, "src/lib/engine/constraints.ts"),
      "utf8"
    );

    expect(fs.existsSync(path.resolve(ROOT, "src/lib/engine/clause-coordination.ts"))).toBe(
      false
    );
    expect(generate).not.toContain("clause-coordination");
    expect(generate).not.toContain("ensureCoordinatedClauses");
    expect(generate).not.toContain("judgeCoordinatedClauseShape");
    expect(gate).not.toMatch(/Coordonnée|coordinated/);
    expect(renderer).not.toContain("coordinated_clause");
    expect(renderer).not.toContain("ensureCoordinatedClauses");
    expect(naturalness).not.toContain("ensureCoordinatedClauses");
    expect(bansPanel).not.toContain('"coordinated"');
    expect(grade).not.toContain("promptMatchesRolledClauseForm");
    expect(dbIndex).toContain("purgeCoordonneeClauseForm");
    expect(constraints).not.toContain('"coordinated"');
  });

  it("remaining clause forms still resolve without Coordonnée", () => {
    const declarative = SEED_NODES.find((n) => n.node_id === "clause_declarative");
    expect(declarative).toBeTruthy();
    expect(getClauseCode(declarative!)).toBe("declarative");
    expect(SEED_NODES.filter((n) => n.category === "clause_form").map((n) => n.metadata.code)).not.toContain(
      "coordinated"
    );
  });
});
