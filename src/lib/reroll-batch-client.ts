import {
  isRerollBatchTransientError,
  mergeCountMaps,
  type RerollBatchStepResult,
} from "@/lib/reroll-batch-progress";

const STEP_RETRY_ATTEMPTS = 3;

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** One short server round-trip (avoids long-lived stream timeouts on Fly). */
export async function fetchRerollBatchStep(): Promise<RerollBatchStepResult> {
  const res = await fetch("/api/rerolls/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ count: 1 }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<RerollBatchStepResult> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "Batch step failed.");
  }
  return {
    requested: typeof data.requested === "number" ? data.requested : 1,
    completed: typeof data.completed === "number" ? data.completed : 0,
    outcomes: data.outcomes && typeof data.outcomes === "object" ? data.outcomes : {},
    deny_reasons:
      data.deny_reasons && typeof data.deny_reasons === "object" ? data.deny_reasons : {},
    catalog_hits: typeof data.catalog_hits === "number" ? data.catalog_hits : 0,
    denials_logged: typeof data.denials_logged === "number" ? data.denials_logged : 0,
    errors: Array.isArray(data.errors)
      ? data.errors.filter((e): e is string => typeof e === "string")
      : [],
  };
}

export async function fetchRerollBatchStepWithRetry(
  maxAttempts = STEP_RETRY_ATTEMPTS
): Promise<RerollBatchStepResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fetchRerollBatchStep();
    } catch (err) {
      lastErr = err;
      if (!isRerollBatchTransientError(err) || attempt === maxAttempts - 1) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Batch step failed.");
}

export type RerollBatchClientProgress = {
  /** Exercises attempted so far (drives the progress bar). */
  attempted: number;
  /** Successfully generated exercises so far. */
  completed: number;
  requested: number;
  outcomes: Record<string, number>;
  deny_reasons: Record<string, number>;
  catalog_hits: number;
  denials_logged: number;
  errors: string[];
};

/**
 * Run N one-exercise batch steps on the client so analytics can refresh after
 * each exercise and a mid-run network blip only retries one step.
 */
export async function runRerollBatchClientSteps(params: {
  count: number;
  onProgress: (progress: RerollBatchClientProgress) => void | Promise<void>;
  onStepComplete?: (progress: RerollBatchClientProgress) => void | Promise<void>;
}): Promise<RerollBatchClientProgress> {
  const requested = Math.max(1, Math.floor(params.count));
  const progress: RerollBatchClientProgress = {
    attempted: 0,
    completed: 0,
    requested,
    outcomes: {},
    deny_reasons: {},
    catalog_hits: 0,
    denials_logged: 0,
    errors: [],
  };

  const snapshot = (): RerollBatchClientProgress => ({
    attempted: progress.attempted,
    completed: progress.completed,
    requested: progress.requested,
    outcomes: { ...progress.outcomes },
    deny_reasons: { ...progress.deny_reasons },
    catalog_hits: progress.catalog_hits,
    denials_logged: progress.denials_logged,
    errors: [...progress.errors],
  });

  await params.onProgress(snapshot());

  for (let i = 0; i < requested; i++) {
    try {
      const step = await fetchRerollBatchStepWithRetry();
      progress.completed += step.completed;
      mergeCountMaps(progress.outcomes, step.outcomes);
      mergeCountMaps(progress.deny_reasons, step.deny_reasons);
      progress.catalog_hits += step.catalog_hits;
      progress.denials_logged += step.denials_logged;
      for (const err of step.errors) {
        if (progress.errors.length < 20) progress.errors.push(err);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Batch step failed.";
      if (progress.errors.length < 20) progress.errors.push(message);
    }

    progress.attempted = i + 1;
    const next = snapshot();
    await params.onProgress(next);
    await params.onStepComplete?.(next);
  }

  return snapshot();
}
