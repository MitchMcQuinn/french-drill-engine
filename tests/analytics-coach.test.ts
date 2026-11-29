import { describe, expect, it } from "vitest";
import { polishCoachSummary } from "@/lib/llm/analytics-coach";
import type { CoachSummary } from "@/lib/analytics-insights";

describe("polishCoachSummary", () => {
  it("returns the heuristic draft when Gemini is not configured", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const draft: CoachSummary = {
        headline: "Accuracy is climbing",
        body: "You have 8 graded drills at 63% overall (5 clean).",
        focus: "Auxiliary eviction",
      };
      const polished = await polishCoachSummary({
        draft,
        allowedFocus: ["Auxiliary eviction"],
        statsJson: JSON.stringify({ attempts: 8, accuracy_pct: 63 }),
      });
      expect(polished).toEqual(draft);
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
