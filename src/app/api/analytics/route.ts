import {
  API_RATE_LIMITS,
  jsonPrivate,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { getAnalyticsSummary } from "@/db/repository";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "analytics-read", API_RATE_LIMITS.analyticsRead);
  if (caller instanceof Response) return caller;

  try {
    const summary = getAnalyticsSummary(viewerDataKey(caller));
    return jsonPrivate(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load analytics.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
