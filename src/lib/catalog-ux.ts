import type { PromptRenderOutput, RollResult } from "@/lib/types";

export type CatalogStatusFilter = "all" | "approved";

export type CatalogListItem = {
  catalog_key: string;
  approved: boolean;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
  verb: string;
  tense: string;
  clause: string;
  frame: string;
  subject: string;
  complement: string;
  line1_prompt: string;
  line2_instruction: string;
  expected_line1: string;
  expected_line2: string;
};

export type CatalogFilters = {
  q: string;
  verb: string;
  tense: string;
  clause: string;
  frame: string;
  status: CatalogStatusFilter;
};

export type CatalogFacets = {
  verbs: string[];
  tenses: string[];
  clauses: string[];
  frames: string[];
};

export const EMPTY_CATALOG_FILTERS: CatalogFilters = {
  q: "",
  verb: "",
  tense: "",
  clause: "",
  frame: "",
  status: "all",
};

export const EMPTY_CATALOG_FACETS: CatalogFacets = {
  verbs: [],
  tenses: [],
  clauses: [],
  frames: [],
};

export function catalogPageBlurb(): string {
  return "Browse shared exercises that were graded correct and Natural-French approved. Filter by verb, tense, clause form, or frame.";
}

function lemmaOf(node: { lemma?: string } | null | undefined): string {
  return node?.lemma?.trim() ?? "";
}

export function catalogItemFromParts(params: {
  catalog_key: string;
  approved: boolean;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
  roll: RollResult | null;
  prompt: PromptRenderOutput | null;
}): CatalogListItem {
  return {
    catalog_key: params.catalog_key,
    approved: params.approved,
    approved_by: params.approved_by,
    created_at: params.created_at,
    updated_at: params.updated_at,
    verb: lemmaOf(params.roll?.verb),
    tense: lemmaOf(params.roll?.tense_mood),
    clause: lemmaOf(params.roll?.clause_form),
    frame: lemmaOf(params.roll?.syntactic_frame),
    subject: lemmaOf(params.roll?.subject),
    complement: lemmaOf(params.roll?.complement_noun),
    line1_prompt: params.prompt?.line1_prompt?.trim() ?? "",
    line2_instruction: params.prompt?.line2_instruction?.trim() ?? "",
    expected_line1: params.prompt?.expected_line1_canonical?.trim() ?? "",
    expected_line2: params.prompt?.expected_line2_canonical?.trim() ?? "",
  };
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "fr")
  );
}

export function catalogFacets(items: CatalogListItem[]): CatalogFacets {
  return {
    verbs: uniqueSorted(items.map((item) => item.verb)),
    tenses: uniqueSorted(items.map((item) => item.tense)),
    clauses: uniqueSorted(items.map((item) => item.clause)),
    frames: uniqueSorted(items.map((item) => item.frame)),
  };
}

export function parseCatalogStatus(value: string | null | undefined): CatalogStatusFilter {
  if (value === "approved") return value;
  return "all";
}

export function filterCatalogItems(
  items: CatalogListItem[],
  filters: CatalogFilters
): CatalogListItem[] {
  const q = filters.q.trim().toLowerCase();
  return items.filter((item) => {
    // Catalog storage is approved-only; keep the approved filter for API compatibility.
    if (filters.status === "approved" && !item.approved) return false;
    if (filters.verb && item.verb !== filters.verb) return false;
    if (filters.tense && item.tense !== filters.tense) return false;
    if (filters.clause && item.clause !== filters.clause) return false;
    if (filters.frame && item.frame !== filters.frame) return false;
    if (!q) return true;
    const haystack = [
      item.verb,
      item.tense,
      item.clause,
      item.frame,
      item.subject,
      item.complement,
      item.line1_prompt,
      item.line2_instruction,
      item.expected_line1,
      item.expected_line2,
      item.catalog_key,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

/** Fill verb/subject/complement from the catalog key when roll JSON is missing. */
export function applyCatalogKeyFallbacks(
  item: CatalogListItem,
  lemmaForNodeId: (nodeId: string) => string
): CatalogListItem {
  if (item.verb) return item;
  const parts = item.catalog_key.split("|");
  return {
    ...item,
    verb: lemmaForNodeId(parts[3] ?? "") || item.verb,
    complement: item.complement || lemmaForNodeId(parts[4] ?? ""),
    subject: item.subject || lemmaForNodeId(parts[5] ?? ""),
  };
}
