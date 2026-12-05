import { generateApprovedDrill } from "@/lib/llm/generate-drill";
import { listGateRerolls } from "@/db/repository";

export const REROLL_BATCH_MAX = 100;

export type RerollBatchResult = {
  requested: number;
  completed: number;
  outcomes: Record<string, number>;
  deny_reasons: Record<string, number>;
  denials_logged: number;
  errors: string[];
};

export async function runRerollBatchGenerate(params: {
  count: number;
  viewerId?: string;
}): Promise<RerollBatchResult> {
  const requested = Math.max(1, Math.min(REROLL_BATCH_MAX, Math.floor(params.count)));
  const before = listGateRerolls(500).length;
  const outcomes: Record<string, number> = {};
  const denyReasons: Record<string, number> = {};
  const errors: string[] = [];
  let completed = 0;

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
      completed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "batch generate failed";
      errors.push(message);
      console.error("[reroll-batch] generate failed", { index: i + 1, message });
    }
  }

  const after = listGateRerolls(500).length;
  return {
    requested,
    completed,
    outcomes,
    deny_reasons: denyReasons,
    denials_logged: Math.max(0, after - before),
    errors: errors.slice(0, 20),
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
