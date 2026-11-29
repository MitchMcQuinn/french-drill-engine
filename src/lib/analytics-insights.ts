export interface AttemptInsightRow {
  created_at: string;
  is_correct: boolean;
  error_nodes: string[];
}

export interface WeightInsightPoint {
  created_at: string;
  dynamic_weight: number;
  error_rate: number;
  event_type: string;
}

export interface MechanicInsight {
  node_id: string;
  lemma: string;
  dynamic_weight: number;
  attempts: number;
  errors: number;
  error_rate: number;
  history: WeightInsightPoint[];
}

export interface DailyProgressPoint {
  date: string;
  attempts: number;
  correct: number;
  accuracy_pct: number;
}

export interface RollingAccuracyPoint {
  index: number;
  created_at: string;
  is_correct: boolean;
  rolling_accuracy_pct: number;
  cumulative_accuracy_pct: number;
}

export interface WeightTrajectory {
  node_id: string;
  lemma: string;
  points: Array<{ created_at: string; dynamic_weight: number; error_rate_pct: number }>;
}

export interface ErrorTally {
  node_id: string;
  lemma: string;
  count: number;
}

export interface CoachSummary {
  headline: string;
  body: string;
  focus: string | null;
}

export interface AnalyticsProgress {
  rolling_accuracy: RollingAccuracyPoint[];
  daily: DailyProgressPoint[];
  weight_trajectories: WeightTrajectory[];
  error_tallies: ErrorTally[];
  first_half_accuracy_pct: number | null;
  second_half_accuracy_pct: number | null;
  accuracy_delta_pct: number | null;
}

const ROLLING_WINDOW = 5;
const WEIGHT_TRAJECTORY_LIMIT = 4;
const WEIGHT_POINTS_LIMIT = 30;

function pct(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function chronologicalAttempts(rows: AttemptInsightRow[]): AttemptInsightRow[] {
  return [...rows].sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    if (ta !== tb) return ta - tb;
    return a.created_at.localeCompare(b.created_at);
  });
}

export function buildRollingAccuracy(
  rows: AttemptInsightRow[],
  windowSize = ROLLING_WINDOW
): RollingAccuracyPoint[] {
  const ordered = chronologicalAttempts(rows);
  let correctSoFar = 0;
  return ordered.map((row, idx) => {
    if (row.is_correct) correctSoFar += 1;
    const start = Math.max(0, idx + 1 - windowSize);
    const window = ordered.slice(start, idx + 1);
    const windowCorrect = window.filter((r) => r.is_correct).length;
    return {
      index: idx + 1,
      created_at: row.created_at,
      is_correct: row.is_correct,
      rolling_accuracy_pct: pct(windowCorrect, window.length),
      cumulative_accuracy_pct: pct(correctSoFar, idx + 1),
    };
  });
}

export function buildDailyProgress(rows: AttemptInsightRow[]): DailyProgressPoint[] {
  const buckets = new Map<string, { attempts: number; correct: number }>();
  for (const row of chronologicalAttempts(rows)) {
    const key = dayKey(row.created_at);
    const current = buckets.get(key) ?? { attempts: 0, correct: 0 };
    current.attempts += 1;
    if (row.is_correct) current.correct += 1;
    buckets.set(key, current);
  }
  return [...buckets.entries()].map(([date, b]) => ({
    date,
    attempts: b.attempts,
    correct: b.correct,
    accuracy_pct: pct(b.correct, b.attempts),
  }));
}

export function splitAccuracy(rows: AttemptInsightRow[]): {
  first_half_accuracy_pct: number | null;
  second_half_accuracy_pct: number | null;
  accuracy_delta_pct: number | null;
} {
  const ordered = chronologicalAttempts(rows);
  if (ordered.length < 6) {
    return {
      first_half_accuracy_pct: null,
      second_half_accuracy_pct: null,
      accuracy_delta_pct: null,
    };
  }
  const mid = Math.floor(ordered.length / 2);
  const first = ordered.slice(0, mid);
  const second = ordered.slice(mid);
  const firstPct = pct(first.filter((r) => r.is_correct).length, first.length);
  const secondPct = pct(second.filter((r) => r.is_correct).length, second.length);
  return {
    first_half_accuracy_pct: firstPct,
    second_half_accuracy_pct: secondPct,
    accuracy_delta_pct: secondPct - firstPct,
  };
}

export function tallyErrorNodes(
  rows: AttemptInsightRow[],
  lemmaById: Record<string, string>
): ErrorTally[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const id of row.error_nodes) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([node_id, count]) => ({
      node_id,
      lemma: lemmaById[node_id] ?? node_id,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.lemma.localeCompare(b.lemma));
}

export function buildWeightTrajectories(mechanics: MechanicInsight[]): WeightTrajectory[] {
  return [...mechanics]
    .filter((m) => m.history.length > 0)
    .sort((a, b) => {
      if (b.dynamic_weight !== a.dynamic_weight) return b.dynamic_weight - a.dynamic_weight;
      return b.errors - a.errors;
    })
    .slice(0, WEIGHT_TRAJECTORY_LIMIT)
    .map((m) => ({
      node_id: m.node_id,
      lemma: m.lemma,
      points: m.history.slice(-WEIGHT_POINTS_LIMIT).map((pt) => ({
        created_at: pt.created_at,
        dynamic_weight: Number(pt.dynamic_weight.toFixed(1)),
        error_rate_pct: Math.round(pt.error_rate * 100),
      })),
    }));
}

export function buildAnalyticsProgress(params: {
  attempts: AttemptInsightRow[];
  mechanics: MechanicInsight[];
  lemmaById: Record<string, string>;
}): AnalyticsProgress {
  const split = splitAccuracy(params.attempts);
  return {
    rolling_accuracy: buildRollingAccuracy(params.attempts),
    daily: buildDailyProgress(params.attempts),
    weight_trajectories: buildWeightTrajectories(params.mechanics),
    error_tallies: tallyErrorNodes(params.attempts, params.lemmaById),
    first_half_accuracy_pct: split.first_half_accuracy_pct,
    second_half_accuracy_pct: split.second_half_accuracy_pct,
    accuracy_delta_pct: split.accuracy_delta_pct,
  };
}

function formatPct(n: number): string {
  return `${n}%`;
}

export function composeCoachSummary(params: {
  attempts: number;
  correct: number;
  accuracy_pct: number;
  tracked_nodes: number;
  total_nodes: number;
  progress: AnalyticsProgress;
  mechanics: MechanicInsight[];
}): CoachSummary {
  if (params.attempts === 0) {
    return {
      headline: "No practice yet",
      body: "Complete a few drills in Practice and this snapshot will describe what is improving, what is stuck, and which mechanic Dynamic Mode should keep aiming at.",
      focus: null,
    };
  }

  const hot = [...params.mechanics]
    .filter((m) => m.attempts > 0)
    .sort((a, b) => {
      if (b.dynamic_weight !== a.dynamic_weight) return b.dynamic_weight - a.dynamic_weight;
      if (b.error_rate !== a.error_rate) return b.error_rate - a.error_rate;
      return b.errors - a.errors;
    })[0];

  const topErrors = params.progress.error_tallies.slice(0, 2);
  const delta = params.progress.accuracy_delta_pct;
  const trend =
    delta === null
      ? null
      : delta >= 10
        ? "up"
        : delta <= -10
          ? "down"
          : "flat";

  const headline = hot && hot.dynamic_weight >= 65
    ? `${hot.lemma} is the bottleneck`
    : trend === "up"
      ? "Accuracy is climbing"
      : trend === "down"
        ? "Accuracy slipped recently"
        : params.accuracy_pct >= 70
          ? "Solid recent form"
          : "Still finding the weak spots";

  const sentences: string[] = [];
  sentences.push(
    `You have ${params.attempts} graded drill${params.attempts === 1 ? "" : "s"} at ${formatPct(params.accuracy_pct)} overall (${params.correct} clean).`
  );

  if (trend === "up" && params.progress.first_half_accuracy_pct !== null && params.progress.second_half_accuracy_pct !== null) {
    sentences.push(
      `Rolling form improved from ${formatPct(params.progress.first_half_accuracy_pct)} in the first half to ${formatPct(params.progress.second_half_accuracy_pct)} in the second.`
    );
  } else if (trend === "down" && params.progress.first_half_accuracy_pct !== null && params.progress.second_half_accuracy_pct !== null) {
    sentences.push(
      `Recent form dropped from ${formatPct(params.progress.first_half_accuracy_pct)} to ${formatPct(params.progress.second_half_accuracy_pct)} — the later drills are where the misses cluster.`
    );
  } else if (hot) {
    sentences.push(
      `${hot.lemma} is the loudest signal (${hot.errors}/${hot.attempts} misses, priority ${hot.dynamic_weight}).`
    );
  }

  if (topErrors.length > 0 && (!hot || topErrors[0].lemma !== hot.lemma)) {
    const listed = topErrors.map((e) => `${e.lemma} (${e.count})`).join(" and ");
    sentences.push(`Most penalized rules: ${listed}.`);
  } else if (sentences.length < 2 && topErrors.length > 0) {
    sentences.push(`Most penalized rule: ${topErrors[0].lemma} (${topErrors[0].count}).`);
  }

  if (sentences.length < 3) {
    sentences.push(
      `Graph coverage is ${params.tracked_nodes}/${params.total_nodes} nodes touched.`
    );
  }

  return {
    headline,
    body: sentences.slice(0, 3).join(" "),
    focus: hot?.lemma ?? topErrors[0]?.lemma ?? null,
  };
}
