import {
  API_RATE_LIMITS,
  jsonPrivate,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { polishCoachSummary } from "@/lib/llm/analytics-coach";
import { getAnalyticsSummary } from "@/db/repository";
import { isGeminiConfigured } from "@/lib/llm/client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "analytics-coach", API_RATE_LIMITS.coach);
  if (caller instanceof Response) return caller;

  try {
    const summary = getAnalyticsSummary(viewerDataKey(caller));
    const draft = summary.ai_summary;
    const allowedFocus = [
      ...new Set(
        [
          draft.focus,
          ...summary.progress.weight_trajectories.map((w) => w.lemma),
          ...summary.progress.error_tallies.map((e) => e.lemma),
        ].filter((v): v is string => Boolean(v))
      ),
    ];

    const polished = await polishCoachSummary({
      draft,
      allowedFocus,
      statsJson: JSON.stringify({
        attempts: summary.totals.attempts,
        accuracy_pct: summary.totals.accuracy_pct,
        first_half_accuracy_pct: summary.progress.first_half_accuracy_pct,
        second_half_accuracy_pct: summary.progress.second_half_accuracy_pct,
        accuracy_delta_pct: summary.progress.accuracy_delta_pct,
        focus: draft.focus,
      }),
    });

    const source =
      isGeminiConfigured() &&
      (polished.headline !== draft.headline || polished.body !== draft.body)
        ? "gemini"
        : "heuristic";

    return jsonPrivate({
      ai_summary: polished,
      ai_summary_source: source,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load coach snapshot.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
