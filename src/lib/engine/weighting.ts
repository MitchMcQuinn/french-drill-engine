import type { NodeRecord, WeightingMode } from "@/lib/types";

/**
 * Computes the next raw dynamic weight (range: 5..100) using an
 * exponential-decay + error-rate blend.
 *
 * - On an error: sharply boosts weight toward 100 (weighted by alpha and cumulative error rate).
 * - On a mastered execution: exponentially decays weight downward toward a low retention baseline.
 */
export function computeNextDynamicWeight(params: {
  currentDynamicWeight: number;
  attempts: number;
  errors: number;
  hadError: boolean;
  alpha?: number;
}): number {
  const alpha = params.alpha ?? 0.35;
  const current = Math.max(5, Math.min(100, params.currentDynamicWeight));
  const errorRate = params.attempts > 0 ? params.errors / params.attempts : 0;

  let next: number;
  if (params.hadError) {
    // Target spikes high (85..100) depending on cumulative error rate
    const target = 80 + 20 * errorRate;
    next = current + alpha * (target - current) + 6;
  } else {
    // Target decays toward retention baseline (12 + 30 * historical errorRate)
    const target = 12 + 30 * errorRate;
    next = current * (1 - alpha * 0.6) + target * (alpha * 0.6);
  }

  return Number(Math.max(5, Math.min(100, next)).toFixed(2));
}

/**
 * Projects a vector of positive weights onto the probability simplex with
 * box constraints [floor, ceiling] using water-filling clamping.
 *
 * Guarantees:
 * - sum(probabilities) === 1 (within floating-point epsilon)
 * - when n * floor <= 1 <= n * ceiling, every p_i lies in [floor, ceiling]
 */
export function projectProbabilitiesWithGuardrails(
  rawWeights: number[],
  floorPct: number,
  ceilingPct: number
): number[] {
  const n = rawWeights.length;
  if (n === 0) return [];
  if (n === 1) return [1];

  const desiredFloor = Math.max(0, floorPct / 100);
  const desiredCeiling = Math.min(1, ceilingPct / 100);

  // Ensure feasibility when n is small or large
  const floor = Math.min(desiredFloor, 1 / n);
  const ceiling = Math.max(desiredCeiling, 1 / n);

  // Exact capped-simplex projection via monotonic bisection on s:
  // p_i(s) = clamp(s * w_i, floor, ceiling) such that sum_i p_i(s) = 1.
  const sanitized = rawWeights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1e-6));
  const minW = Math.min(...sanitized);

  let lo = 0;
  let hi = ceiling / minW;

  const evalSum = (s: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = s * sanitized[i];
      sum += v < floor ? floor : v > ceiling ? ceiling : v;
    }
    return sum;
  };

  for (let iter = 0; iter < 64; iter++) {
    const mid = (lo + hi) / 2;
    if (evalSum(mid) < 1) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const sStar = (lo + hi) / 2;
  const result = sanitized.map((w) => {
    const v = sStar * w;
    return v < floor ? floor : v > ceiling ? ceiling : v;
  });

  const finalSum = result.reduce((a, b) => a + b, 0);
  return finalSum > 0 ? result.map((p) => p / finalSum) : new Array(n).fill(1 / n);
}

/**
 * Computes normalized selection probabilities for a candidate bucket in either
 * Static Mode or Dynamic Mode (with floor & ceiling guardrails).
 */
export function computeCandidateProbabilities(
  candidates: NodeRecord[],
  mode: WeightingMode,
  guardrails?: { floorPct: number; ceilingPct: number }
): number[] {
  const n = candidates.length;
  if (n === 0) return [];
  if (n === 1) return [1];

  if (mode === "static") {
    const weights = candidates.map((c) => Math.max(0, c.config.static_weight));
    const sum = weights.reduce((a, b) => a + b, 0);
    if (sum <= 0) {
      return new Array(n).fill(1 / n);
    }
    return weights.map((w) => w / sum);
  }

  // Dynamic Mode: use dynamic_weight with floor/ceiling guardrails
  const dynamicWeights = candidates.map((c) => Math.max(1, c.config.dynamic_weight));
  return projectProbabilitiesWithGuardrails(
    dynamicWeights,
    guardrails?.floorPct ?? 5,
    guardrails?.ceilingPct ?? 40
  );
}

export function weightedSample<T>(
  items: T[],
  probabilities: number[],
  rng: () => number = Math.random
): { item: T; index: number; probability: number } {
  if (items.length === 0) {
    throw new Error("Cannot sample from an empty candidate list.");
  }
  const r = rng();
  let cumulative = 0;
  for (let i = 0; i < items.length; i++) {
    cumulative += probabilities[i] ?? 0;
    if (r <= cumulative) {
      return { item: items[i], index: i, probability: probabilities[i] };
    }
  }
  const lastIdx = items.length - 1;
  return { item: items[lastIdx], index: lastIdx, probability: probabilities[lastIdx] };
}
