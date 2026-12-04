import type { GateRerollRecord } from "@/db/repository";

export function rerollCatalogPageBlurb(): string {
  return "Natural-French gate denials that triggered a regenerate. Use these reasons to spot recurring prompt or roll problems.";
}

export type RerollCatalogFilters = {
  q: string;
  verb: string;
  reason: string;
};

export const EMPTY_REROLL_FILTERS: RerollCatalogFilters = {
  q: "",
  verb: "",
  reason: "",
};

export type RerollCatalogFacets = {
  verbs: string[];
  reasons: string[];
};

export const EMPTY_REROLL_FACETS: RerollCatalogFacets = {
  verbs: [],
  reasons: [],
};

export function rerollCatalogFacets(items: GateRerollRecord[]): RerollCatalogFacets {
  const verbs = new Set<string>();
  const reasons = new Set<string>();
  for (const item of items) {
    if (item.verb.trim()) verbs.add(item.verb.trim());
    if (item.reason.trim()) reasons.add(item.reason.trim());
  }
  return {
    verbs: [...verbs].sort((a, b) => a.localeCompare(b, "fr")),
    reasons: [...reasons].sort((a, b) => a.localeCompare(b, "en")),
  };
}

export function filterRerollCatalogItems(
  items: GateRerollRecord[],
  filters: RerollCatalogFilters
): GateRerollRecord[] {
  const q = filters.q.trim().toLowerCase();
  const verb = filters.verb.trim().toLowerCase();
  const reason = filters.reason.trim().toLowerCase();
  return items.filter((item) => {
    if (verb && item.verb.toLowerCase() !== verb) return false;
    if (reason && item.reason.toLowerCase() !== reason) return false;
    if (!q) return true;
    const haystack = [
      item.reason,
      item.verb,
      item.tense,
      item.clause_form,
      item.frame,
      item.subject,
      item.complement,
      item.line1_prompt,
      item.expected_line1,
      item.expected_line2,
    ]
      .join("\n")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function rerollOutcomeLabel(item: GateRerollRecord): string {
  return item.will_reroll ? "Rerolled" : "Retry cap";
}
