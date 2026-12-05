import { generateApprovedDrill } from "@/lib/llm/generate-drill";
import { listGateRerolls } from "@/db/repository";
import type {
  RerollBatchDoneEvent,
  RerollBatchProgressEvent,
} from "@/lib/reroll-batch-progress";

export const REROLL_BATCH_MAX = 100;

export type RerollBatchResult = {
  requested: number;
  completed: number;
  outcomes: Record<string, number>;
  deny_reasons: Record<string, number>;
  /** Served from an already-approved shared catalog entry. */
  catalog_hits: number;
  denials_logged: number;
  errors: string[];
};

/** Count when generate reused a saved catalog drill (hit or fallback). */
export function isRerollBatchCatalogHit(params: {
  outcome: string;
  llmProvider: string;
}): boolean {
  return (
    params.llmProvider === "catalog" ||
    params.outcome === "catalog_fallback"
  );
}

export async function runRerollBatchGenerate(params: {
  count: number;
  viewerId?: string;
  onProgress?: (event: RerollBatchProgressEvent) => void | Promise<void>;
}): Promise<RerollBatchResult> {
  const requested = Math.max(1, Math.min(REROLL_BATCH_MAX, Math.floor(params.count)));
  const before = listGateRerolls(500).length;
  const outcomes: Record<string, number> = {};
  const denyReasons: Record<string, number> = {};
  const errors: string[] = [];
  let completed = 0;
  let catalogHits = 0;

  for (let i = 0; i < requested; i++) {
    try {
      const gated = await generateApprovedDrill({
        viewerId: params.viewerId,
        skipDailyQuota: true,
      });
      outcomes[gated.outcome] = (outcomes[gated.outcome] ?? 0) + 1;
      for (const entry of gated.logs) {
        if (entry.decision !== "deny") continue;
        denyReasons[entry.reason] = (denyReasons[entry.reason] ?? 0) + 1;
      }
      if (
        isRerollBatchCatalogHit({
          outcome: gated.outcome,
          llmProvider: gated.payload.llm_provider,
        })
      ) {
        catalogHits += 1;
      }
      completed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "batch generate failed";
      errors.push(message);
      console.error("[reroll-batch] generate failed", { index: i + 1, message });
    }

    await params.onProgress?.({
      type: "progress",
      completed,
      requested,
      outcomes: { ...outcomes },
      deny_reasons: { ...denyReasons },
      catalog_hits: catalogHits,
      errors: errors.slice(0, 20),
    });
  }

  const after = listGateRerolls(500).length;
  return {
    requested,
    completed,
    outcomes,
    deny_reasons: denyReasons,
    catalog_hits: catalogHits,
    denials_logged: Math.max(0, after - before),
    errors: errors.slice(0, 20),
  };
}

export function toRerollBatchDoneEvent(result: RerollBatchResult): RerollBatchDoneEvent {
  return {
    type: "done",
    requested: result.requested,
    completed: result.completed,
    outcomes: result.outcomes,
    deny_reasons: result.deny_reasons,
    catalog_hits: result.catalog_hits,
    denials_logged: result.denials_logged,
    errors: result.errors,
  };
}

export function parseRerollBatchCount(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(REROLL_BATCH_MAX, Math.floor(n));
}
