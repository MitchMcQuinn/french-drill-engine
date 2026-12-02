import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "./index";
import { drillAttempts, engineConfig, nodes, nodeWeightHistory } from "./schema";
import { SEED_NODES } from "./seed-data";
import {
  buildAnalyticsProgress,
  composeCoachSummary,
} from "@/lib/analytics-insights";
import { analyticsCanonicalFromAttempt } from "@/lib/canonical-sentences";
import {
  clampAdaptationAlpha,
  clampCeilingPct,
  clampFloorPct,
} from "@/lib/config-ux";
import { practiceErrorLabel } from "@/lib/error-labels";
import { computeNextDynamicWeight } from "@/lib/engine/weighting";
import type {
  EngineConfigRecord,
  GradeOutput,
  NodeCategory,
  NodeRecord,
  PromptRenderOutput,
  RollResult,
} from "@/lib/types";

function rowToNodeRecord(row: typeof nodes.$inferSelect): NodeRecord {
  let parsedMeta: Record<string, unknown> = {};
  try {
    parsedMeta = JSON.parse(row.metadataJson) as Record<string, unknown>;
  } catch {
    parsedMeta = {};
  }

  return {
    node_id: row.nodeId,
    category: row.category as NodeCategory,
    lemma: row.lemma,
    metadata: parsedMeta,
    config: {
      enabled: Boolean(row.enabled),
      static_weight: row.staticWeight,
      dynamic_weight: row.dynamicWeight,
    },
    stats: {
      attempts: row.attempts,
      errors: row.errors,
      last_seen: row.lastSeen ?? null,
    },
  };
}

export function getAllNodes(category?: NodeCategory): NodeRecord[] {
  const db = getDb();
  const rows = category
    ? db.select().from(nodes).where(eq(nodes.category, category)).all()
    : db.select().from(nodes).all();
  return rows.map(rowToNodeRecord);
}

export function getNodeById(nodeId: string): NodeRecord | null {
  const db = getDb();
  const row = db.select().from(nodes).where(eq(nodes.nodeId, nodeId)).get();
  return row ? rowToNodeRecord(row) : null;
}

export function createNode(input: {
  node_id?: string;
  category: NodeCategory;
  lemma: string;
  metadata: Record<string, unknown>;
  enabled?: boolean;
  static_weight?: number;
  dynamic_weight?: number;
}): NodeRecord {
  const db = getDb();
  const slug = input.lemma
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

  const baseId = input.node_id?.trim() || `${input.category}_${slug || crypto.randomBytes(3).toString("hex")}`;
  const existing = getNodeById(baseId);
  const nodeId = existing ? `${baseId}_${crypto.randomBytes(2).toString("hex")}` : baseId;
  const now = new Date().toISOString();

  db.insert(nodes)
    .values({
      nodeId,
      category: input.category,
      lemma: input.lemma.trim(),
      metadataJson: JSON.stringify(input.metadata ?? {}),
      enabled: input.enabled ?? true,
      staticWeight: input.static_weight ?? 50,
      dynamicWeight: input.dynamic_weight ?? 50,
      attempts: 0,
      errors: 0,
      lastSeen: null,
      createdAt: now,
    })
    .run();

  return getNodeById(nodeId)!;
}

export function updateNode(
  nodeId: string,
  patch: {
    lemma?: string;
    metadata?: Record<string, unknown>;
    enabled?: boolean;
    static_weight?: number;
    dynamic_weight?: number;
  }
): NodeRecord | null {
  const db = getDb();
  const existing = getNodeById(nodeId);
  if (!existing) return null;

  const updates: Partial<typeof nodes.$inferInsert> = {};
  if (patch.lemma !== undefined) updates.lemma = patch.lemma;
  if (patch.metadata !== undefined) updates.metadataJson = JSON.stringify(patch.metadata);
  if (patch.enabled !== undefined) updates.enabled = patch.enabled;
  if (patch.static_weight !== undefined) {
    updates.staticWeight = Math.max(0, Math.min(100, patch.static_weight));
  }
  if (patch.dynamic_weight !== undefined) {
    updates.dynamicWeight = Math.max(1, Math.min(100, patch.dynamic_weight));
  }

  db.update(nodes).set(updates).where(eq(nodes.nodeId, nodeId)).run();
  return getNodeById(nodeId);
}

export function deleteNode(nodeId: string): boolean {
  const db = getDb();
  const existing = getNodeById(nodeId);
  if (!existing) return false;
  db.delete(nodes).where(eq(nodes.nodeId, nodeId)).run();
  return true;
}

export function getEngineConfig(): EngineConfigRecord {
  const db = getDb();
  const row = db.select().from(engineConfig).where(eq(engineConfig.id, "default")).get();
  if (!row) {
    const now = new Date().toISOString();
    return {
      id: "default",
      mode: "dynamic",
      dynamic_floor_pct: 5,
      dynamic_ceiling_pct: 40,
      decay_alpha: 0.35,
      active_phase: 3,
      updated_at: now,
    };
  }
  return {
    id: row.id,
    mode: "dynamic",
    dynamic_floor_pct: clampFloorPct(row.dynamicFloorPct),
    dynamic_ceiling_pct: clampCeilingPct(row.dynamicCeilingPct, row.dynamicFloorPct),
    decay_alpha: clampAdaptationAlpha(row.decayAlpha),
    active_phase: 3,
    updated_at: row.updatedAt,
  };
}

export function updateEngineConfig(patch: {
  dynamic_floor_pct?: number;
  dynamic_ceiling_pct?: number;
  decay_alpha?: number;
}): EngineConfigRecord {
  const db = getDb();
  const current = getEngineConfig();
  const now = new Date().toISOString();

  const nextFloor = clampFloorPct(patch.dynamic_floor_pct ?? current.dynamic_floor_pct);
  const nextCeiling = clampCeilingPct(
    patch.dynamic_ceiling_pct ?? current.dynamic_ceiling_pct,
    nextFloor
  );

  db.update(engineConfig)
    .set({
      mode: "dynamic",
      dynamicFloorPct: nextFloor,
      dynamicCeilingPct: nextCeiling,
      decayAlpha: clampAdaptationAlpha(patch.decay_alpha ?? current.decay_alpha),
      activePhase: 3,
      updatedAt: now,
    })
    .where(eq(engineConfig.id, "default"))
    .run();

  return getEngineConfig();
}

export function resetSeedWeights(): void {
  const db = getDb();
  const seedMap = new Map(SEED_NODES.map((n) => [n.node_id, n]));
  for (const [id, seed] of seedMap.entries()) {
    db.update(nodes)
      .set({
        enabled: seed.config.enabled,
        staticWeight: seed.config.static_weight,
        dynamicWeight: seed.config.dynamic_weight,
      })
      .where(eq(nodes.nodeId, id))
      .run();
  }
}

export function applyCreditAssignment(params: {
  errorNodes: string[];
  masteredNodes: string[];
  decayAlpha: number;
}): Array<{ node_id: string; lemma: string; before: number; after: number; outcome: "error" | "mastered" }> {
  const db = getDb();
  const now = new Date().toISOString();
  const changes: Array<{
    node_id: string;
    lemma: string;
    before: number;
    after: number;
    outcome: "error" | "mastered";
  }> = [];

  const errorSet = new Set(params.errorNodes);
  const masteredSet = new Set(params.masteredNodes.filter((id) => !errorSet.has(id)));

  const processNode = (nodeId: string, hadError: boolean) => {
    const node = getNodeById(nodeId);
    if (!node) return;

    const nextAttempts = node.stats.attempts + 1;
    const nextErrors = node.stats.errors + (hadError ? 1 : 0);
    const nextDynamic = computeNextDynamicWeight({
      currentDynamicWeight: node.config.dynamic_weight,
      attempts: nextAttempts,
      errors: nextErrors,
      hadError,
      alpha: params.decayAlpha,
    });

    db.update(nodes)
      .set({
        attempts: nextAttempts,
        errors: nextErrors,
        dynamicWeight: nextDynamic,
        lastSeen: now,
      })
      .where(eq(nodes.nodeId, nodeId))
      .run();

    db.insert(nodeWeightHistory)
      .values({
        nodeId,
        dynamicWeight: nextDynamic,
        errorRate: nextAttempts > 0 ? nextErrors / nextAttempts : 0,
        eventType: hadError ? "error" : "mastered",
        createdAt: now,
      })
      .run();

    changes.push({
      node_id: nodeId,
      lemma: node.lemma,
      before: Number(node.config.dynamic_weight.toFixed(1)),
      after: Number(nextDynamic.toFixed(1)),
      outcome: hadError ? "error" : "mastered",
    });
  };

  for (const id of errorSet) processNode(id, true);
  for (const id of masteredSet) processNode(id, false);

  return changes;
}

export function recordDrillAttempt(params: {
  viewerId: string;
  roll: RollResult;
  prompt: PromptRenderOutput;
  userLine1: string;
  userLine2: string;
  grade: GradeOutput;
}): string {
  const db = getDb();
  const id = `att_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  db.insert(drillAttempts)
    .values({
      id,
      viewerId: params.viewerId,
      rollJson: JSON.stringify(params.roll),
      promptJson: JSON.stringify(params.prompt),
      userLine1: params.userLine1,
      userLine2: params.userLine2,
      isCorrect: params.grade.is_correct,
      canonicalCorrection: params.grade.canonical_correction,
      feedbackSummary: params.grade.feedback_summary,
      errorNodesJson: JSON.stringify(params.grade.error_nodes),
      masteredNodesJson: JSON.stringify(params.grade.mastered_nodes),
      modeUsed: params.roll.mode_used,
      createdAt: now,
    })
    .run();

  return id;
}

export function getDrillAttemptForViewer(
  viewerId: string,
  attemptId: string
): { roll: RollResult; prompt: PromptRenderOutput } | null {
  const report = getDrillAttemptReportForViewer(viewerId, attemptId);
  if (!report) return null;
  return { roll: report.roll, prompt: report.prompt };
}

export interface DrillAttemptReportRecord {
  id: string;
  createdAt: string;
  userLine1: string;
  userLine2: string;
  isCorrect: boolean;
  canonicalCorrection: string;
  feedbackSummary: string;
  errorNodes: string[];
  roll: RollResult;
  prompt: PromptRenderOutput;
}

export function getDrillAttemptReportForViewer(
  viewerId: string,
  attemptId: string
): DrillAttemptReportRecord | null {
  if (!viewerId || !attemptId) return null;
  const db = getDb();
  const row = db
    .select()
    .from(drillAttempts)
    .where(and(eq(drillAttempts.id, attemptId), eq(drillAttempts.viewerId, viewerId)))
    .get();
  if (!row) return null;
  try {
    return {
      id: row.id,
      createdAt: row.createdAt,
      userLine1: row.userLine1,
      userLine2: row.userLine2,
      isCorrect: Boolean(row.isCorrect),
      canonicalCorrection: row.canonicalCorrection,
      feedbackSummary: row.feedbackSummary,
      errorNodes: JSON.parse(row.errorNodesJson) as string[],
      roll: JSON.parse(row.rollJson) as RollResult,
      prompt: JSON.parse(row.promptJson) as PromptRenderOutput,
    };
  } catch {
    return null;
  }
}

export function getAnalyticsSummary(viewerId: string) {
  const db = getDb();
  const allNodes = getAllNodes();
  const attempts = viewerId
    ? db
        .select()
        .from(drillAttempts)
        .where(eq(drillAttempts.viewerId, viewerId))
        .orderBy(desc(drillAttempts.createdAt))
        .all()
    : [];

  const history = db
    .select()
    .from(nodeWeightHistory)
    .orderBy(desc(nodeWeightHistory.id))
    .limit(200)
    .all();

  const totalAttempts = attempts.length;
  const totalCorrect = attempts.filter((a) => a.isCorrect).length;
  const accuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;

  // Group history per node (oldest -> newest)
  const historyByNode: Record<string, Array<{ dynamic_weight: number; error_rate: number; event_type: string; created_at: string }>> = {};
  for (const h of [...history].reverse()) {
    if (!historyByNode[h.nodeId]) historyByNode[h.nodeId] = [];
    historyByNode[h.nodeId].push({
      dynamic_weight: h.dynamicWeight,
      error_rate: h.errorRate,
      event_type: h.eventType,
      created_at: h.createdAt,
    });
  }

  // Top bottlenecks: prioritize nodes with errors or elevated dynamic weights
  const bottlenecks = allNodes
    .filter((n) => n.config.enabled && (n.stats.attempts > 0 || n.category === "mechanic"))
    .map((n) => ({
      node_id: n.node_id,
      category: n.category,
      lemma: n.lemma,
      dynamic_weight: Number(n.config.dynamic_weight.toFixed(1)),
      static_weight: n.config.static_weight,
      attempts: n.stats.attempts,
      errors: n.stats.errors,
      error_rate: n.stats.attempts > 0 ? Math.round((n.stats.errors / n.stats.attempts) * 100) : 0,
      last_seen: n.stats.last_seen,
      history: historyByNode[n.node_id] ?? [],
    }))
    .sort((a, b) => {
      if (b.dynamic_weight !== a.dynamic_weight) return b.dynamic_weight - a.dynamic_weight;
      return b.errors - a.errors;
    });

  const nodeById = new Map(allNodes.map((n) => [n.node_id, n]));
  const recentAttempts = attempts.slice(0, 40).map((a) => {
    const roll = JSON.parse(a.rollJson) as RollResult;
    const errorNodes = JSON.parse(a.errorNodesJson) as string[];
    return {
      id: a.id,
      verb: roll.verb?.lemma ?? "—",
      tense: roll.tense_mood?.lemma ?? "—",
      frame: roll.syntactic_frame?.lemma ?? "—",
      clause_form: roll.clause_form?.lemma ?? "—",
      user_line1: a.userLine1,
      user_line2: a.userLine2,
      is_correct: Boolean(a.isCorrect),
      canonical_correction: analyticsCanonicalFromAttempt({
        storedCanonical: a.canonicalCorrection,
        promptJson: a.promptJson,
      }),
      feedback_summary: a.feedbackSummary,
      error_nodes: errorNodes,
      error_tags: errorNodes.map((id) => ({
        id,
        label: practiceErrorLabel(id, nodeById.get(id)),
      })),
      mastered_nodes: JSON.parse(a.masteredNodesJson) as string[],
      mode_used: a.modeUsed,
      created_at: a.createdAt,
    };
  });

  const lemmaById: Record<string, string> = {};
  for (const n of allNodes) lemmaById[n.node_id] = n.lemma;

  const mechanics = bottlenecks.filter((b) => b.category === "mechanic");
  const progress = buildAnalyticsProgress({
    attempts: attempts.map((a) => ({
      created_at: a.createdAt,
      is_correct: Boolean(a.isCorrect),
      error_nodes: JSON.parse(a.errorNodesJson) as string[],
    })),
    mechanics,
    lemmaById,
  });

  const trackedNodes = allNodes.filter((n) => n.stats.attempts > 0).length;
  const ai_summary = composeCoachSummary({
    attempts: totalAttempts,
    correct: totalCorrect,
    accuracy_pct: accuracy,
    tracked_nodes: trackedNodes,
    total_nodes: allNodes.length,
    progress,
    mechanics,
  });

  return {
    config: getEngineConfig(),
    totals: {
      attempts: totalAttempts,
      correct: totalCorrect,
      accuracy_pct: accuracy,
      tracked_nodes: trackedNodes,
      total_nodes: allNodes.length,
    },
    bottlenecks: bottlenecks.slice(0, 20),
    mechanics,
    recent_attempts: recentAttempts,
    progress,
    ai_summary,
    ai_summary_source: "heuristic" as const,
  };
}
