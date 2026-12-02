import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const DASH = path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx");
const CHART = path.resolve(process.cwd(), "src/components/DynamicWeightTimeline.tsx");
const TIMELINE = path.resolve(process.cwd(), "src/lib/analytics-timeline.ts");

describe("Analytics dashboard wiring", () => {
  it("is a filterable dynamic-weight timeline", () => {
    const dash = fs.readFileSync(DASH, "utf8");
    const chart = fs.readFileSync(CHART, "utf8");
    expect(dash).toContain("DynamicWeightTimeline");
    expect(dash).toContain("/api/analytics");
    expect(dash).not.toContain("/api/analytics/coach");
    expect(dash).not.toContain("AI snapshot");
    expect(dash).not.toContain("KPI Strip");
    expect(dash).not.toContain("AnalyticsProgressCharts");
    expect(chart).toContain('data-analytics-range={option.id}');
    expect(chart).toContain('data-analytics-family={option.id}');
    expect(chart).toContain('data-analytics-category');
    expect(chart).toContain("data-analytics-chart");
    expect(chart).toContain("data-analytics-scrubber");
    expect(chart).toContain("data-analytics-playhead");
    expect(chart).toContain("weightAxisTickColor");
    expect(chart).toContain("data-analytics-topic-marker");
    expect(chart).toContain("topicChangesNear");
    expect(chart).toContain("ANALYTICS_TIME_RANGES");
    expect(chart).toContain("ANALYTICS_FAMILIES");
    expect(chart).toContain("categoriesForFamily");
    const timeline = fs.readFileSync(TIMELINE, "utf8");
    expect(timeline).toContain('id: "today", label: "Today"');
    expect(timeline).toContain('id: "week", label: "This week"');
    expect(timeline).toContain('id: "month", label: "This month"');
    expect(timeline).toContain('id: "all", label: "All time"');
    expect(timeline).toContain('id: "grammar", label: "Grammar"');
    expect(timeline).toContain('id: "lexicon", label: "Lexicon"');
    expect(chart).not.toContain("Accuracy over attempts");
    expect(chart).not.toContain("Drills per day");
    expect(dash).toContain("longestStreak");
    expect(chart).toContain("data-analytics-best-streak");
    expect(chart).toContain("Best streak");
  });
});
