import { describe, expect, it } from "vitest";
import { SEED_NODES } from "@/db/seed-data";
import {
  computeCandidateProbabilities,
  computeNextDynamicWeight,
  projectProbabilitiesWithGuardrails,
} from "@/lib/engine/weighting";

describe("Static & Dynamic Weighting Engine", () => {
  it("normalizes Static Mode probabilities proportionally to static_weight", () => {
    const frames = SEED_NODES.filter((n) => n.category === "syntactic_frame").slice(0, 3);
    const custom = frames.map((f, idx) => ({
      ...f,
      config: { ...f.config, static_weight: [10, 30, 60][idx] },
    }));

    const probs = computeCandidateProbabilities(custom, "static");
    expect(probs[0]).toBeCloseTo(0.1, 5);
    expect(probs[1]).toBeCloseTo(0.3, 5);
    expect(probs[2]).toBeCloseTo(0.6, 5);
  });

  it("enforces Dynamic Mode floor (5%) and ceiling (40%) guardrails while summing to 1", () => {
    // Extremely skewed weights: one massive bottleneck (100), four near-zero (1)
    const probs = projectProbabilitiesWithGuardrails([100, 1, 1, 1, 1], 5, 40);
    const sum = probs.reduce((a, b) => a + b, 0);

    expect(sum).toBeCloseTo(1.0, 6);
    expect(probs[0]).toBeLessThanOrEqual(0.4 + 1e-6);
    for (const p of probs) {
      expect(p).toBeGreaterThanOrEqual(0.05 - 1e-6);
      expect(p).toBeLessThanOrEqual(0.4 + 1e-6);
    }
  });

  it("spikes dynamic weight on error and exponentially decays on mastery", () => {
    const start = 50;
    const afterError = computeNextDynamicWeight({
      currentDynamicWeight: start,
      attempts: 1,
      errors: 1,
      hadError: true,
      alpha: 0.35,
    });
    expect(afterError).toBeGreaterThan(start);

    const afterMastery = computeNextDynamicWeight({
      currentDynamicWeight: afterError,
      attempts: 2,
      errors: 1,
      hadError: false,
      alpha: 0.35,
    });
    expect(afterMastery).toBeLessThan(afterError);

    // Repeated mastery decays steadily toward baseline without dropping below 5
    let w = afterMastery;
    for (let i = 3; i <= 15; i++) {
      w = computeNextDynamicWeight({
        currentDynamicWeight: w,
        attempts: i,
        errors: 1,
        hadError: false,
        alpha: 0.35,
      });
    }
    expect(w).toBeGreaterThanOrEqual(5);
    expect(w).toBeLessThan(30);
  });
});
