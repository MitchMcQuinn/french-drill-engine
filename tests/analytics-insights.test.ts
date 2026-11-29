import { describe, expect, it } from "vitest";
import {
  buildAnalyticsProgress,
  buildDailyProgress,
  buildRollingAccuracy,
  composeCoachSummary,
  splitAccuracy,
  tallyErrorNodes,
  type AttemptInsightRow,
  type MechanicInsight,
} from "@/lib/analytics-insights";

function attempt(partial: Partial<AttemptInsightRow> & { created_at: string; is_correct: boolean }): AttemptInsightRow {
  return {
    error_nodes: [],
    ...partial,
  };
}

const improving: AttemptInsightRow[] = [
  attempt({ created_at: "2026-11-20T10:00:00.000Z", is_correct: false, error_nodes: ["aux_eviction"] }),
  attempt({ created_at: "2026-11-20T11:00:00.000Z", is_correct: false, error_nodes: ["aux_eviction"] }),
  attempt({ created_at: "2026-11-21T10:00:00.000Z", is_correct: false, error_nodes: ["clitic_order"] }),
  attempt({ created_at: "2026-11-21T11:00:00.000Z", is_correct: true }),
  attempt({ created_at: "2026-11-22T10:00:00.000Z", is_correct: true }),
  attempt({ created_at: "2026-11-22T11:00:00.000Z", is_correct: true }),
  attempt({ created_at: "2026-11-23T10:00:00.000Z", is_correct: true }),
  attempt({ created_at: "2026-11-23T11:00:00.000Z", is_correct: true }),
];

const auxMechanic: MechanicInsight = {
  node_id: "aux_eviction",
  lemma: "Auxiliary eviction",
  dynamic_weight: 78,
  attempts: 4,
  errors: 3,
  error_rate: 75,
  history: [
    { created_at: "2026-11-20T10:00:00.000Z", dynamic_weight: 50, error_rate: 1, event_type: "error" },
    { created_at: "2026-11-20T11:00:00.000Z", dynamic_weight: 62, error_rate: 1, event_type: "error" },
    { created_at: "2026-11-21T10:00:00.000Z", dynamic_weight: 70, error_rate: 0.75, event_type: "error" },
    { created_at: "2026-11-23T11:00:00.000Z", dynamic_weight: 78, error_rate: 0.75, event_type: "error" },
  ],
};

describe("buildRollingAccuracy", () => {
  it("is empty for no attempts", () => {
    expect(buildRollingAccuracy([])).toEqual([]);
  });

  it("tracks rolling 5-drill and cumulative accuracy as form improves", () => {
    const series = buildRollingAccuracy(improving);
    expect(series).toHaveLength(8);
    expect(series[0]).toMatchObject({ index: 1, rolling_accuracy_pct: 0, cumulative_accuracy_pct: 0 });
    expect(series[3].cumulative_accuracy_pct).toBe(25);
    expect(series[7].cumulative_accuracy_pct).toBe(63);
    expect(series[7].rolling_accuracy_pct).toBe(100);
    expect(series[7].rolling_accuracy_pct).toBeGreaterThan(series[2].rolling_accuracy_pct);
  });
});

describe("buildDailyProgress", () => {
  it("buckets attempts by UTC day", () => {
    const daily = buildDailyProgress(improving);
    expect(daily.map((d) => d.date)).toEqual([
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
    ]);
    expect(daily[0]).toMatchObject({ attempts: 2, correct: 0, accuracy_pct: 0 });
    expect(daily[2]).toMatchObject({ attempts: 2, correct: 2, accuracy_pct: 100 });
    expect(daily[3].accuracy_pct).toBeGreaterThan(daily[0].accuracy_pct);
  });
});

describe("splitAccuracy", () => {
  it("returns nulls until there are 6 drills", () => {
    expect(splitAccuracy(improving.slice(0, 5)).accuracy_delta_pct).toBeNull();
  });

  it("reports a positive delta when the second half is cleaner", () => {
    const split = splitAccuracy(improving);
    expect(split.first_half_accuracy_pct).toBe(25);
    expect(split.second_half_accuracy_pct).toBe(100);
    expect(split.accuracy_delta_pct).toBe(75);
  });
});

describe("tallyErrorNodes", () => {
  it("counts penalized rules with lemmas", () => {
    const tallies = tallyErrorNodes(improving, {
      aux_eviction: "Auxiliary eviction",
      clitic_order: "Clitic order",
    });
    expect(tallies[0]).toEqual({ node_id: "aux_eviction", lemma: "Auxiliary eviction", count: 2 });
    expect(tallies[1]).toEqual({ node_id: "clitic_order", lemma: "Clitic order", count: 1 });
  });
});

describe("composeCoachSummary", () => {
  it("explains the empty state", () => {
    const summary = composeCoachSummary({
      attempts: 0,
      correct: 0,
      accuracy_pct: 0,
      tracked_nodes: 0,
      total_nodes: 90,
      progress: buildAnalyticsProgress({ attempts: [], mechanics: [], lemmaById: {} }),
      mechanics: [],
    });
    expect(summary.headline).toMatch(/no practice/i);
    expect(summary.focus).toBeNull();
    expect(summary.body).toMatch(/Practice/);
  });

  it("calls out an improving trend and the hot mechanic", () => {
    const progress = buildAnalyticsProgress({
      attempts: improving,
      mechanics: [auxMechanic],
      lemmaById: { aux_eviction: "Auxiliary eviction", clitic_order: "Clitic order" },
    });
    const summary = composeCoachSummary({
      attempts: 8,
      correct: 5,
      accuracy_pct: 63,
      tracked_nodes: 12,
      total_nodes: 90,
      progress,
      mechanics: [auxMechanic],
    });
    expect(summary.body).toMatch(/8 graded drills/);
    expect(summary.body).toMatch(/63%/);
    expect(summary.body).toMatch(/100%/);
    expect(summary.focus).toBe("Auxiliary eviction");
    expect(progress.weight_trajectories[0].points.map((p) => p.dynamic_weight)).toEqual([
      50, 62, 70, 78,
    ]);
  });

  it("uses the bottleneck headline when priority is hot", () => {
    const progress = buildAnalyticsProgress({
      attempts: improving.slice(0, 4),
      mechanics: [auxMechanic],
      lemmaById: { aux_eviction: "Auxiliary eviction" },
    });
    const summary = composeCoachSummary({
      attempts: 4,
      correct: 1,
      accuracy_pct: 25,
      tracked_nodes: 6,
      total_nodes: 90,
      progress,
      mechanics: [auxMechanic],
    });
    expect(summary.headline).toBe("Auxiliary eviction is the bottleneck");
  });
});
