import type { GateRerollRecord, GenerationOutcomeRecord } from "@/db/repository";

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

/** Chip text when a gate denial created a permanent combination ban. */
export function rerollBanChipLabel(item: GateRerollRecord): string | null {
  if (!item.ban_applied) return null;
  if (item.ban_label.trim()) return `Ban · ${item.ban_label.trim()}`;
  if (item.ban_kind?.trim()) return `Ban · ${item.ban_kind.trim()}`;
  return "Ban applied";
}


export type RerollHealthPoint = {
  bucket_start: string;
  total: number;
  reroll_required: number;
  first_pass: number;
  fallback_or_cap: number;
  error_rate_pct: number;
};

export const REROLL_HEALTH_SEQUENCE_BUCKET_SIZE = 10;

export const REROLL_HEALTH_RECENT_LIMIT_MAX = 5000;

/** localStorage key for the Generation health "Latest N" filter. */
export const REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY =
  "french-drill-engine:reroll-health-recent-limit" as const;

/**
 * Parse the Generation health "latest N" input.
 * Empty / invalid → null (all-time). Positive integers are clamped to the max.
 */
export function parseRerollHealthRecentLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.floor(n), REROLL_HEALTH_RECENT_LIMIT_MAX);
}

/** Canonical string to persist for a Latest N value (empty = all-time). */
export function serializeRerollHealthRecentLimitRaw(raw: string): string {
  const limit = parseRerollHealthRecentLimit(raw);
  return limit == null ? "" : String(limit);
}

/** Read the persisted Latest N filter from localStorage (browser only). */
export function readStoredRerollHealthRecentLimitRaw(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window === "undefined"
    ? null
    : window.localStorage
): string {
  if (!storage) return "";
  try {
    const raw = storage.getItem(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY) ?? "";
    return serializeRerollHealthRecentLimitRaw(raw);
  } catch {
    return "";
  }
}

/** Persist the Latest N filter (or clear it when blank / invalid). */
export function writeStoredRerollHealthRecentLimitRaw(
  raw: string,
  storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined = typeof window ===
  "undefined"
    ? null
    : window.localStorage
): void {
  if (!storage) return;
  const serialized = serializeRerollHealthRecentLimitRaw(raw);
  try {
    if (!serialized) storage.removeItem(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY);
    else storage.setItem(REROLL_HEALTH_RECENT_LIMIT_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota / private-mode failures; the in-memory value still works.
  }
}

/** Newest-first slice of generation outcomes for the health window. */
export function selectRecentGenerationOutcomes(
  rows: GenerationOutcomeRecord[],
  recentLimit: number | null
): GenerationOutcomeRecord[] {
  const ordered = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (recentLimit == null) return ordered;
  return ordered.slice(0, recentLimit);
}

export function rerollHealthSummary(rows: GenerationOutcomeRecord[]): {
  total: number;
  first_pass: number;
  reroll_required: number;
  fallback_or_cap: number;
  error_rate_pct: number;
} {
  const total = rows.length;
  const rerollRequired = rows.filter((r) => r.reroll_count > 0 || r.outcome !== "approve").length;
  const firstPass = rows.filter((r) => r.reroll_count === 0 && r.outcome === "approve").length;
  const fallbackOrCap = rows.filter((r) => r.outcome !== "approve").length;
  return {
    total,
    first_pass: firstPass,
    reroll_required: rerollRequired,
    fallback_or_cap: fallbackOrCap,
    error_rate_pct: total > 0 ? Math.round((rerollRequired / total) * 1000) / 10 : 0,
  };
}

export function buildRerollHealthTimeline(rows: GenerationOutcomeRecord[]): RerollHealthPoint[] {
  const ordered = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const points: RerollHealthPoint[] = [];
  for (let i = 0; i < ordered.length; i += REROLL_HEALTH_SEQUENCE_BUCKET_SIZE) {
    const bucketRows = ordered.slice(i, i + REROLL_HEALTH_SEQUENCE_BUCKET_SIZE);
    if (bucketRows.length === 0) continue;
    const current: RerollHealthPoint = {
      bucket_start: bucketRows[0]?.created_at ?? new Date().toISOString(),
      total: 0,
      reroll_required: 0,
      first_pass: 0,
      fallback_or_cap: 0,
      error_rate_pct: 0,
    };
    for (const row of bucketRows) {
      current.total += 1;
      const rerolled = row.reroll_count > 0 || row.outcome !== "approve";
      if (rerolled) current.reroll_required += 1;
      else current.first_pass += 1;
      if (row.outcome !== "approve") current.fallback_or_cap += 1;
    }
    current.error_rate_pct = Math.round((current.reroll_required / current.total) * 1000) / 10;
    points.push(current);
  }
  return points;
}
