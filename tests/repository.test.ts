import fs from "fs";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";

const TEST_DB_PATH = path.resolve(process.cwd(), "data/test-integration.db");
process.env.DATABASE_URL = TEST_DB_PATH;

import {
  applyCreditAssignment,
  createNode,
  deleteNode,
  getAllNodes,
  getAnalyticsSummary,
  getEngineConfig,
  getNodeById,
  updateEngineConfig,
} from "@/db/repository";

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
});

describe("SQLite + Drizzle Repository & Credit Assignment", () => {
  it("auto-seeds grammar, lexicon, and mechanic nodes on first access", () => {
    const allNodes = getAllNodes();
    expect(allNodes.length).toBeGreaterThan(90);

    const verbs = getAllNodes("verb");
    expect(verbs.length).toBeGreaterThanOrEqual(25);

    const config = getEngineConfig();
    expect(config.mode).toBe("static");
    expect(config.dynamic_floor_pct).toBe(5);
    expect(config.dynamic_ceiling_pct).toBe(40);
  });

  it("applies targeted credit assignment only to error_nodes and mastered_nodes", () => {
    const beforeAux = getNodeById("aux_eviction")!;
    const beforeAgreement = getNodeById("direct_object_agreement")!;
    const beforeUnrelated = getNodeById("passive_agreement")!;

    const changes = applyCreditAssignment({
      errorNodes: ["aux_eviction"],
      masteredNodes: ["direct_object_agreement"],
      decayAlpha: 0.35,
    });

    expect(changes).toHaveLength(2);

    const afterAux = getNodeById("aux_eviction")!;
    const afterAgreement = getNodeById("direct_object_agreement")!;
    const afterUnrelated = getNodeById("passive_agreement")!;

    expect(afterAux.config.dynamic_weight).toBeGreaterThan(beforeAux.config.dynamic_weight);
    expect(afterAux.stats.errors).toBe(1);
    expect(afterAux.stats.attempts).toBe(1);

    expect(afterAgreement.config.dynamic_weight).toBeLessThan(
      beforeAgreement.config.dynamic_weight
    );
    expect(afterAgreement.stats.errors).toBe(0);
    expect(afterAgreement.stats.attempts).toBe(1);

    // Unrelated node must remain completely untouched
    expect(afterUnrelated.config.dynamic_weight).toBe(beforeUnrelated.config.dynamic_weight);
    expect(afterUnrelated.stats.attempts).toBe(0);
  });

  it("supports custom lexicon CRUD and dynamic config updates", () => {
    const created = createNode({
      category: "noun",
      lemma: "cuisinière",
      metadata: {
        gender: "F",
        number: "sg",
        elision: false,
        semantic_tags: ["#human", "#appliance"],
      },
    });
    expect(created.node_id).toBe("noun_cuisiniere");

    const updatedConfig = updateEngineConfig({ mode: "dynamic", dynamic_floor_pct: 6 });
    expect(updatedConfig.mode).toBe("dynamic");
    expect(updatedConfig.dynamic_floor_pct).toBe(6);

    const summary = getAnalyticsSummary();
    expect(summary.mechanics.length).toBeGreaterThanOrEqual(10);

    expect(deleteNode(created.node_id)).toBe(true);
    expect(getNodeById(created.node_id)).toBeNull();
  });
});
