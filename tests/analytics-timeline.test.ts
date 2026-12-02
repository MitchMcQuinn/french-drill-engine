import { describe, expect, it } from "vitest";
import {
  buildDynamicWeightSeries,
  clipSeriesToWindow,
  familyForCategory,
  formatTimelineTick,
  seriesValueAt,
  timeRangeBounds,
  topicChangesNear,
  uniqueTimeTicks,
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
    ...partial,
  };
}

function event(
  id: number,
  node_id: string,
  created_at: string,
  dynamic_weight: number
): TimelineEvent {
  return { id, node_id, created_at, dynamic_weight };
}

const timeline: AnalyticsTimeline = {
  nodes: [
    node({ node_id: "tense_present", category: "tense_mood", lemma: "Présent" }),
    node({ node_id: "tense_pc", category: "tense_mood", lemma: "Passé composé" }),
    node({ node_id: "clause_neg", category: "clause_form", lemma: "Negative" }),
    node({ node_id: "verb_sortir", category: "verb", lemma: "sortir" }),
    node({ node_id: "noun_cave", category: "noun", lemma: "cave" }),
  ],
  events: [
    event(1, "tense_present", "2026-11-20T10:00:00.000Z", 50),
    event(2, "tense_present", "2026-11-20T11:00:00.000Z", 70),
    event(3, "clause_neg", "2026-11-21T09:00:00.000Z", 40),
    event(4, "verb_sortir", "2026-11-21T12:00:00.000Z", 80),
    event(5, "noun_cave", "2026-11-22T08:00:00.000Z", 55),
    event(6, "tense_pc", "2026-12-02T15:00:00.000Z", 62),
    event(7, "verb_sortir", "2026-12-02T16:00:00.000Z", 45),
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
  it("carries yesterday's tense weight into today as a flat line", () => {
    const now = new Date("2026-12-02T18:00:00.000Z");
    const { startMs, endMs } = timeRangeBounds("today", now);
    const series = buildDynamicWeightSeries({
      timeline,
      family: "grammar",
      category: "tense_mood",
      startMs,
      endMs,
    });
    expect(series.map((s) => s.id).sort()).toEqual(["tense_pc", "tense_present"]);
    const present = series.find((s) => s.id === "tense_present");
    expect(present?.points[0]).toMatchObject({ t: startMs, weight: 70 });
    expect(present?.points.at(-1)).toMatchObject({ t: endMs, weight: 70 });
  });

  it("plots Grammar as one line per subcategory", () => {
    const series = buildDynamicWeightSeries({
      timeline,
      family: "grammar",
      category: "all",
      startMs: new Date("2026-11-01T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    expect(series.map((s) => s.label).sort()).toEqual(["Clause Forms", "Tenses & Moods"]);
    const tenses = series.find((s) => s.id === "tense_mood");
    expect(tenses?.points.some((p) => p.weight === 50)).toBe(true);
    expect(tenses?.points.some((p) => p.weight === 70)).toBe(true);
    expect(tenses?.points.at(-1)?.weight).toBe(62);
  });

  it("plots each drill’s topics instead of averaging the whole catalog", () => {
    const cooling: AnalyticsTimeline = {
      nodes: [
        node({ node_id: "tense_present", category: "tense_mood", lemma: "Présent" }),
        node({ node_id: "tense_pc", category: "tense_mood", lemma: "Passé composé" }),
      ],
      events: [
        event(1, "tense_present", "2026-12-02T10:00:00.000Z", 42),
        event(2, "tense_present", "2026-12-02T11:00:00.000Z", 36),
        event(3, "tense_present", "2026-12-02T12:00:00.000Z", 31),
        event(4, "tense_pc", "2026-12-02T13:00:00.000Z", 42),
      ],
    };
    const series = buildDynamicWeightSeries({
      timeline: cooling,
      family: "grammar",
      category: "all",
      startMs: new Date("2026-12-02T09:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const tenses = series.find((s) => s.id === "tense_mood");
    const weights = tenses?.points.map((p) => p.weight) ?? [];
    expect(weights).toContain(42);
    expect(weights).toContain(36);
    expect(weights).toContain(31);
    expect(tenses?.points.at(-1)?.weight).toBe(42);
    expect(weights.some((w, i) => i > 0 && w > 36 && weights[i - 1] === 31)).toBe(true);
    expect(weights).not.toContain(36.5);
    expect(tenses?.markers).toEqual([
      expect.objectContaining({
        added: ["Passé composé"],
        removed: ["Présent"],
      }),
    ]);
    const switchAt = tenses?.markers[0]?.t ?? 0;
    expect(
      topicChangesNear(series, switchAt, 9 * 60 * 60 * 1000).map((row) => row.seriesId)
    ).toEqual(["tense_mood"]);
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
    expect(series[0].points.some((p) => p.weight === 80)).toBe(true);
    expect(series[0].points.at(-1)?.weight).toBe(45);
  });

  it("caps busy subcategories to the topics with the most movement", () => {
    const busy: AnalyticsTimeline = {
      nodes: Array.from({ length: 10 }, (_, i) =>
        node({
          node_id: `verb_${i}`,
          category: "verb",
          lemma: `verb-${i}`,
        })
      ),
      events: Array.from({ length: 10 }, (_, i) =>
        event(i + 1, `verb_${i}`, `2026-12-01T0${i}:00:00.000Z`, 50 + i * 4)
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
    expect(series.map((s) => s.id)).toEqual(["verb_9", "verb_8", "verb_7"]);
  });
});

describe("clipSeriesToWindow and playhead", () => {
  it("keeps a step through a zoomed window", () => {
    const series = buildDynamicWeightSeries({
      timeline,
      family: "lexicon",
      category: "verb",
      startMs: new Date("2026-11-01T00:00:00.000Z").getTime(),
      endMs: new Date("2026-12-02T18:00:00.000Z").getTime(),
    });
    const zoomStart = new Date("2026-12-02T00:00:00.000Z").getTime();
    const zoomEnd = new Date("2026-12-02T18:00:00.000Z").getTime();
    const clipped = clipSeriesToWindow(series, zoomStart, zoomEnd);
    expect(clipped[0].points[0].t).toBe(zoomStart);
    expect(clipped[0].points[0].weight).toBe(80);
    expect(seriesValueAt(clipped[0], new Date("2026-12-02T16:30:00.000Z").getTime())).toBe(45);
  });

  it("formats today ticks as times", () => {
    expect(formatTimelineTick(new Date("2026-12-02T15:00:00.000Z").getTime(), "today")).toMatch(
      /\d/
    );
  });

  it("colors y-axis ticks toward the preferred direction", () => {
    expect(weightAxisTickColor(0)).toBe("#34d399");
    expect(weightAxisTickColor(50)).toBe("#fbbf24");
    expect(weightAxisTickColor(100)).toBe("#f87171");
  });

  it("drops duplicate x-axis date labels across several days", () => {
    const start = new Date("2026-11-30T08:00:00.000Z").getTime();
    const end = new Date("2026-12-02T18:00:00.000Z").getTime();
    const ticks = uniqueTimeTicks(start, end, "week");
    const labels = ticks.map((t) => formatTimelineTick(t, "week", end - start));
    expect(labels).toHaveLength(new Set(labels).size);
    expect(labels.some((label) => /Dec|Nov/.test(label))).toBe(true);
  });

  it("uses clock times when All time is a single day", () => {
    const start = new Date("2026-12-02T10:00:00.000Z").getTime();
    const end = new Date("2026-12-02T18:00:00.000Z").getTime();
    const ticks = uniqueTimeTicks(start, end, "all");
    const labels = ticks.map((t) => formatTimelineTick(t, "all", end - start));
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.every((label) => /\d/.test(label))).toBe(true);
    expect(labels.some((label) => /Dec/.test(label))).toBe(false);
  });
});
