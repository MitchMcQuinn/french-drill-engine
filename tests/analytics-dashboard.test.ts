import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const DASH = path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx");
const CHARTS = path.resolve(process.cwd(), "src/components/AnalyticsProgressCharts.tsx");

describe("Analytics dashboard wiring", () => {
  it("puts the AI snapshot at the top and renders time graphs", () => {
    const dash = fs.readFileSync(DASH, "utf8");
    expect(dash.indexOf("AI snapshot")).toBeGreaterThan(0);
    expect(dash.indexOf("AI snapshot")).toBeLessThan(dash.indexOf("KPI Strip"));
    expect(dash).toContain("AnalyticsProgressCharts");
    expect(dash).toContain('aria-label="AI snapshot of current practice"');
    expect(dash).toContain("/api/analytics/coach");
  });

  it("charts accuracy, daily volume, daily accuracy, and priority pressure", () => {
    const src = fs.readFileSync(CHARTS, "utf8");
    expect(src).toContain("Accuracy over attempts");
    expect(src).toContain("Drills per day");
    expect(src).toContain("Daily accuracy");
    expect(src).toContain("Priority pressure");
    expect(src).toContain("Progress over time");
  });
});
