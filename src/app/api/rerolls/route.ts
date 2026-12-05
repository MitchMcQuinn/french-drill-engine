import { listAdaptiveRollRules, listGateRerolls, listGenerationOutcomes } from "@/db/repository";
import { explainAdaptiveRule } from "@/lib/adaptive-constraints";
import {
  EMPTY_REROLL_FILTERS,
  buildRerollHealthTimeline,
  filterRerollCatalogItems,
  rerollCatalogFacets,
  rerollHealthSummary,
  type RerollCatalogFilters,
} from "@/lib/reroll-catalog-ux";
import { API_RATE_LIMITS, jsonPrivate, requireApiCaller, requireRole } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const caller = await requireApiCaller(
    request,
    "reroll-catalog-read",
    API_RATE_LIMITS.rerollCatalogRead
  );
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  const url = new URL(request.url);
  const filters: RerollCatalogFilters = {
    q: url.searchParams.get("q") ?? EMPTY_REROLL_FILTERS.q,
    verb: url.searchParams.get("verb") ?? EMPTY_REROLL_FILTERS.verb,
    reason: url.searchParams.get("reason") ?? EMPTY_REROLL_FILTERS.reason,
  };
  const all = listGateRerolls();
  const generation = listGenerationOutcomes(5000);
  const adaptive = listAdaptiveRollRules({ activeOnly: true, limit: 50 });
  return jsonPrivate({
    items: filterRerollCatalogItems(all, filters),
    facets: rerollCatalogFacets(all),
    total: all.length,
    generation_outcomes: generation,
    generation_summary: rerollHealthSummary(generation),
    generation_timeline: buildRerollHealthTimeline(generation),
    adaptive_rules: adaptive.map((rule) => ({
      ...rule,
      explanation: explainAdaptiveRule(rule),
    })),
  });
}
