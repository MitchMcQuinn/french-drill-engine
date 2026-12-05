import { describe, expect, it } from "vitest";
import {
  FOCUS_AXIS_TICKS,
  buildDynamicWeightSeries,
  defaultCategoryForFamily,
  clipSeriesToWindow,
  drillsInRange,
  familyForCategory,
  formatPlayheadDrill,
  formatPlayheadStep,
  remapChanceToFocusAxis,
  selectionChancesPct,
  sequenceAxisLabels,
  sequenceEnd,
  seriesValueAt,
  timeRangeBounds,
  weightAxisTickColor,
  type AnalyticsTimeline,
  type TimelineEvent,
  type TimelineNode,
} from "@/lib/analytics-timeline";

function node(
  partial: Pick<TimelineNode, "node_id" | "category" | "lemma"> & Partial<TimelineNode>
): TimelineNode {
  return {
    family: familyForCategory(partial.category),
    current_weight: 50,
    enabled: true,
    ...partial,
  };
}

function event(
  id: number,
  node_id: string,
  created_at: string,
  dynamic_weight: number,
  event_type: TimelineEvent["event_type"] = "mastered"
): TimelineEvent {
  return { id, node_id, created_at, dynamic_weight, event_type };
}

function focusAt(weights: number[], index = 0, floor = 5, ceiling = 40): number {
  const chances = selectionChancesPct(weights, floor, ceiling);
  return remapChanceToFocusAxis(chances[index] ?? 0, floor, ceiling);
}

function extraNodes(
  category: TimelineNode["category"],
  prefix: string,
  count: number
): TimelineNode[] {
  return Array.from({ length: count }, (_, i) =>
    node({ node_id: `${prefix}_${i}`, category, lemma: `${prefix}-${i}` })
  );
}

function tenseSet(): TimelineNode[] {
  return [
    node({ node_id: "tense_present", category: "tense_mood", lemma: "Présent" }),
    node({ node_id: "tense_pc", category: "tense_mood", lemma: "Passé composé" }),
    ...extraNodes("tense_mood", "tense_extra", 4),
  ];
}

const timeline: AnalyticsTimeline = {
  floorPct: 5,
  ceilingPct: 40,
  nodes: [
    ...tenseSet(),
    node({ node_id: "clause_neg", category: "clause_form", lemma: "Negative" }),
    node({ node_id: "clause_decl", category: "clause_form", lemma: "Declarative" }),
    ...extraNodes("clause_form", "clause_extra", 2),
    node({ node_id: "verb_sortir", category: "verb", lemma: "sortir" }),
    node({ node_id: "verb_aller", category: "verb", lemma: "aller" }),
    ...extraNodes("verb", "verb_extra", 4),
    node({ node_id: "noun_cave", category: "noun", lemma: "cave" }),
    node({ node_id: "noun_ville", category: "noun", lemma: "ville" }),
    ...extraNodes("noun", "noun_extra", 2),
  ],
  events: [
    event(1, "tense_present", "2026-11-20T10:00:00.000Z", 50, "mastered"),
    event(2, "tense_present", "2026-11-20T11:00:00.000Z", 70, "error"),
    event(3, "clause_neg", "2026-11-21T09:00:00.000Z", 40, "mastered"),
    event(4, "verb_sortir", "2026-11-21T12:00:00.000Z", 80, "error"),
    event(5, "noun_cave", "2026-11-22T08:00:00.000Z", 55, "mastered"),
    event(6, "tense_pc", "2026-12-02T15:00:00.000Z", 62, "mastered"),
    event(7, "verb_sortir", "2026-12-02T16:00:00.000Z", 45, "mastered"),
  ],
};

describe("timeRangeBounds", () => {
  const now = new Date("2026-12-02T18:00:00.000-05:00");

  it("starts today at local midnight", () => {
    const bounds = timeRangeBounds("today", now);
    expect(new Date(bounds.startMs).getHours()).toBe(0);
    expect(bounds.endMs).toBe(now.getTime());
    expect(bounds.startMs).toBeLessThan(bounds.endMs);
  });

  it("starts this week on Monday", () => {
    const bounds = timeRangeBounds("week", now);
    expect(new Date(bounds.startMs).getDay()).toBe(1);
  });

  it("starts this month on the 1st", () => {
    const bounds = timeRangeBounds("month", now);
    const start = new Date(bounds.startMs);
    expect(start.getDate()).toBe(1);
    expect(start.getMonth()).toBe(now.getMonth());
  });

  it("starts all time at the earliest event", () => {
    const earliest = new Date("2026-11-20T10:00:00.000Z").getTime();
    const bounds = timeRangeBounds("all", now, earliest);
    expect(bounds.startMs).toBe(earliest);
    expect(bounds.endMs).toBe(now.getTime());
  });
});

describe("buildDynamicWeightSeries", () => {
  it("defaults Grammar to Clause Forms and Lexicon to Verbs", () => {
    expect(defaultCategoryForFamily("grammar")).toBe("clause_form");
    expect(defaultCategoryForFamily("lexicon")).toBe("verb");
  });

  it("maps chance onto the Focus on weak topics axis between floor and ceiling", () => {
    expect(FOCUS_AXIS_TICKS.map((tick) => tick.label)).toEqual(["Low", "Medium", "High"]);
    expect(remapChanceToFocusAxis(5, 5, 40)).toBe(0);
    expect(remapChanceToFocusAxis(40, 5, 40)).toBe(100);
    expect(remapChanceToFocusAxis(22.5, 5, 40)).toBe(50);
    expect(focusAt([100, 50, 50, 50, 50, 50])).toBeGreaterThan(focusAt([5, 50, 50, 50, 50, 50]));
  });

  it("carries yesterday's elevated chance across today's sequence until it is practiced again", () => {
    const startMs = new Date("2026-12-02T00:00:00.000Z").getTime();
    const endMs = new Date("2026-12-02T18:00:00.000Z").getTime();
    const drills = drillsInRange(timeline.events, startMs, endMs);
    const series = buildDynamicWeightSeries({
      timeline,
      family: "grammar",
      category: "tense_mood",
      startMs,
      endMs,
      drills,
    });
    expect(series.map((s) => s.id).sort()).toEqual(["tense_pc", "tense_present"]);
    const present = series.find((s) => s.id === "tense_present");
    expect(present?.points[0]?.weight).toBe(focusAt([70, 50, 50, 50, 50, 50]));
    expect(present?.points.at(-1)?.weight).toBe(focusAt([70, 50, 50, 50, 50, 50]));
    expect(sequenceEnd(drills.length)).toBe(drills.length);
  });

  it("plots one line per practiced concept in the selected subcategory", () => {
    const startMs = new Date("2026-11-01T00:00:00.000Z").getTime();
    const endMs = new Date("2026-12-02T18:00:00.000Z").getTime();
    const series = buildDynamicWeightSeries({
      timeline,
      family: "grammar",
      category: "tense_mood",
      startMs,
      endMs,
    });
    expect(series.map((s) => s.id).sort()).toEqual(["tense_pc", "tense_present"]);
    const present = series.find((s) => s.id === "tense_present");
    expect(present?.points.map((p) => p.t)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const afterError = present?.points[2]?.weight ?? 0;
    expect(afterError).toBeGreaterThan(present?.points[1]?.weight ?? 0);
  });

  it("spaces drills equally even when wall-clock gaps are huge", () => {
    const gapped: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: tenseSet(),
      events: [
        event(1, "tense_present", "2026-12-02T00:01:00.000Z", 48, "mastered"),
        event(2, "tense_present", "2026-12-02T23:59:00.000Z", 40, "mastered"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: gapped,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T23:59:59.000Z").getTime(),
    });
    expect(series[0].points.map((p) => p.t)).toEqual([0, 1, 2]);
    const weights = series[0].points.map((p) => p.weight);
    expect(weights[2]).toBeLessThan(weights[1]);
    expect(weights[1]).toBeLessThan(weights[0]);
  });

  it("still spans the full sequence when the range has a single drill", () => {
    const one: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: tenseSet(),
      events: [event(1, "tense_present", "2026-12-02T18:35:00.000Z", 42, "mastered")],
    };
    const series = buildDynamicWeightSeries({
      timeline: one,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T23:59:59.000Z").getTime(),
    });
    expect(sequenceEnd(1)).toBe(1);
    expect(series[0].points.map((p) => p.t)).toEqual([0, 1]);
    expect(series[0].points[1]?.weight).toBeLessThan(series[0].points[0]?.weight ?? 0);
  });

  it("pulls a clean streak toward Low even when engine weights are still mid-range", () => {
    const cooling: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: tenseSet(),
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42, "mastered"),
        event(2, "tense_present", "2026-12-02T11:00:00.000Z", 36, "mastered"),
        event(3, "tense_present", "2026-12-02T12:00:00.000Z", 31, "mastered"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: cooling,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const present = series.find((s) => s.id === "tense_present");
    const weights = present?.points.map((p) => p.weight) ?? [];
    expect(weights).toHaveLength(4);
    expect(weights[1]).toBeLessThan(weights[0]);
    expect(weights[2]).toBeLessThan(weights[1]);
    expect(weights[3]).toBeLessThan(weights[2]);
    expect(present?.markers).toEqual([]);
  });

  it("does not trend up when a clean streak practices different topics in the same category", () => {
    const mixed: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: tenseSet(),
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42, "mastered"),
        event(2, "tense_pc", "2026-12-02T11:00:00.000Z", 42, "mastered"),
        event(3, "tense_extra_0", "2026-12-02T12:00:00.000Z", 42, "mastered"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: mixed,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    expect(series.map((s) => s.id).sort()).toEqual(["tense_extra_0", "tense_pc", "tense_present"]);
    for (const item of series) {
      const weights = item.points.map((p) => p.weight);
      expect(weights[1]).toBeLessThanOrEqual(weights[0]);
      expect(weights[2]).toBeLessThanOrEqual(weights[1]);
      expect(weights[3]).toBeLessThanOrEqual(weights[2]);
    }
  });

  it("raises a verb line toward High when that verb is missed", () => {
    const miss: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: [
        node({ node_id: "verb_etre", category: "verb", lemma: "être" }),
        node({ node_id: "verb_avoir", category: "verb", lemma: "avoir" }),
        ...extraNodes("verb", "verb_extra", 4),
      ],
      events: [
        event(1, "verb_avoir", "2026-12-02T12:00:00.000Z", 40, "mastered"),
        event(2, "verb_etre", "2026-12-02T15:13:00.000Z", 78, "error"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: miss,
      family: "lexicon",
      category: "verb",
      startMs: new Date("2026-12-02T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T23:59:59.000Z").getTime(),
    });
    const etre = series.find((s) => s.id === "verb_etre");
    const weights = etre?.points.map((p) => p.weight) ?? [];
    expect(weights.at(-1) ?? 0).toBeGreaterThan(weights[0] ?? 0);
    expect(weights.at(-1)).toBe(focusAt([78, 40, 50, 50, 50, 50]));
  });

  it("raises focus toward High on a miss and eases it back after a correct answer", () => {
    const miss: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: tenseSet(),
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42, "mastered"),
        event(2, "tense_present", "2026-12-02T11:00:00.000Z", 88, "error"),
        event(3, "tense_present", "2026-12-02T12:00:00.000Z", 60, "mastered"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: miss,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const weights = series[0].points.map((p) => p.weight);
    expect(weights[2]).toBeGreaterThan(weights[1]);
    expect(weights[3]).toBeLessThan(weights[2]);
    expect(weights[2]).toBe(focusAt([88, 50, 50, 50, 50, 50]));
  });

  it("does not treat a Grammar toggle as a miss", () => {
    const toggling: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: [...tenseSet(), node({ node_id: "tense_imp", category: "tense_mood", lemma: "Imparfait" })],
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42, "mastered"),
        event(2, "tense_present", "2026-12-02T11:00:00.000Z", 36, "mastered"),
        event(3, "tense_pc", "2026-12-02T12:00:00.000Z", 50, "enabled"),
        event(4, "tense_present", "2026-12-02T13:00:00.000Z", 31, "mastered"),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: toggling,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const present = series.find((s) => s.id === "tense_present");
    const pc = series.find((s) => s.id === "tense_pc");
    const weights = present?.points.map((p) => p.weight) ?? [];
    expect(weights[2]).toBeLessThan(weights[1]);
    expect(weights[3]).toBe(weights[2]);
    expect(weights[4]).toBeLessThan(weights[2]);
    expect(pc?.markers).toEqual([
      expect.objectContaining({ t: 3, added: ["Passé composé"], removed: [] }),
    ]);
    const mixed: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: [
        node({ node_id: "tense_present", category: "tense_mood", lemma: "Présent" }),
        node({ node_id: "tense_pc", category: "tense_mood", lemma: "Passé composé" }),
      ],
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42, "mastered"),
        event(2, "tense_pc", "2026-12-02T11:00:00.000Z", 48, "mastered"),
      ],
    };
    const mixedSeries = buildDynamicWeightSeries({
      timeline: mixed,
      family: "grammar",
      category: "tense_mood",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    expect(mixedSeries.every((item) => (item.markers ?? []).length === 0)).toBe(true);
  });

  it("keeps Lexicon verb filters off nouns", () => {
    const series = buildDynamicWeightSeries({
      timeline,
      family: "lexicon",
      category: "verb",
      startMs: new Date("2026-11-01T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    expect(series).toHaveLength(1);
    expect(series[0].id).toBe("verb_sortir");
    const atError = series[0].points.find((p) => p.t === 4)?.weight ?? 0;
    const atEnd = series[0].points.at(-1)?.weight ?? 0;
    expect(atError).toBeGreaterThan(atEnd);
  });

  it("caps busy subcategories to the topics with the most movement", () => {
    const busy: AnalyticsTimeline = {
      floorPct: 5,
      ceilingPct: 40,
      nodes: Array.from({ length: 10 }, (_, i) =>
        node({
          node_id: `verb_${i}`,
          category: "verb",
          lemma: `verb-${i}`,
        })
      ),
      events: Array.from({ length: 10 }, (_, i) =>
        event(
          i + 1,
          `verb_${i}`,
          `2026-12-01T0${i}:00:00.000Z`,
          i >= 7 ? 90 : 40,
          i >= 7 ? "error" : "mastered"
        )
      ),
    };
    const series = buildDynamicWeightSeries({
      timeline: busy,
      family: "lexicon",
      category: "verb",
      startMs: new Date("2026-12-01T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-01T23:00:00.000Z").getTime(),
      maxSeries: 3,
    });
    expect(series).toHaveLength(3);
    expect(series.map((s) => s.id).sort()).toEqual(["verb_7", "verb_8", "verb_9"]);
  });
});

describe("clipSeriesToWindow and playhead", () => {
  it("keeps a step through a zoomed sequence window", () => {
    const series = buildDynamicWeightSeries({
      timeline,
      family: "lexicon",
      category: "verb",
      startMs: new Date("2026-11-01T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const clipped = clipSeriesToWindow(series, 5, 7);
    expect(clipped[0].points[0].t).toBe(5);
    expect(seriesValueAt(clipped[0], 7)).toBe(series[0].points.at(-1)?.weight);
  });

  it("labels the sequence, not clock time", () => {
    expect(sequenceAxisLabels()).toEqual({ start: "Earlier", end: "Later" });
    expect(formatPlayheadDrill(0, 4)).toBe("Start of this range");
    expect(formatPlayheadDrill(3, 4)).toBe("Drill 3 of 4");
    expect(
      formatPlayheadStep(1, 1, [
        { index: 0, tMs: 1, updates: [], toggles: [{ node_id: "tense_pc", enabled: true, weight: 50 }] },
      ])
    ).toBe("Grammar / Lexicon toggle");
  });

  it("colors y-axis ticks toward the preferred direction", () => {
    expect(weightAxisTickColor(0)).toBe("#34d399");
    expect(weightAxisTickColor(50)).toBe("#fbbf24");
    expect(weightAxisTickColor(100)).toBe("#f87171");
  });
});
