import crypto from "crypto";
import { desc, eq } from "drizzle-orm";
import { getDb } from "./index";
import { drillAttempts, engineConfig, nodes, nodeWeightHistory } from "./schema";
import { SEED_NODES } from "./seed-data";
import {
  buildAnalyticsProgress,
  composeCoachSummary,
} from "@/lib/analytics-insights";
import { analyticsCanonicalFromAttempt } from "@/lib/canonical-sentences";
import { computeNextDynamicWeight } from "@/lib/engine/weighting";
import type {
  EngineConfigRecord,
  GradeOutput,
  NodeCategory,
  NodeRecord,
  PromptRenderOutput,
  RollResult,
  WeightingMode,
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
      mode: "static",
      dynamic_floor_pct: 5,
      dynamic_ceiling_pct: 40,
      decay_alpha: 0.35,
      active_phase: 3,
      updated_at: now,
    };
  }
  return {
    id: row.id,
    mode: row.mode as WeightingMode,
    dynamic_floor_pct: row.dynamicFloorPct,
    dynamic_ceiling_pct: row.dynamicCeilingPct,
    decay_alpha: row.decayAlpha,
    active_phase: row.activePhase as 1 | 2 | 3,
    updated_at: row.updatedAt,
  };
}

export function updateEngineConfig(patch: {
  mode?: WeightingMode;
  dynamic_floor_pct?: number;
  dynamic_ceiling_pct?: number;
  decay_alpha?: number;
  active_phase?: 1 | 2 | 3;
}): EngineConfigRecord {
  const db = getDb();
  const current = getEngineConfig();
  const now = new Date().toISOString();

  const nextFloor = patch.dynamic_floor_pct ?? current.dynamic_floor_pct;
  const nextCeiling = patch.dynamic_ceiling_pct ?? current.dynamic_ceiling_pct;

  db.update(engineConfig)
    .set({
      mode: patch.mode ?? current.mode,
      dynamicFloorPct: Math.max(1, Math.min(25, nextFloor)),
      dynamicCeilingPct: Math.max(20, Math.min(80, Math.max(nextCeiling, nextFloor + 5))),
      decayAlpha: Math.max(0.05, Math.min(0.8, patch.decay_alpha ?? current.decay_alpha)),
      activePhase: patch.active_phase ?? current.active_phase,
      updatedAt: now,
    })
    .where(eq(engineConfig.id, "default"))
    .run();

  return getEngineConfig();
}

export function applyPhasePreset(phase: 1 | 2 | 3): EngineConfigRecord {
  const db = getDb();
  const all = getAllNodes();

  for (const node of all) {
    if (node.category === "clause_form" || node.category === "tense_mood") {
      const nodePhase = Number(node.metadata.phase ?? 1);
      const shouldEnable = nodePhase <= phase;
      db.update(nodes)
        .set({ enabled: shouldEnable })
        .where(eq(nodes.nodeId, node.node_id))
        .run();
    }
  }

  return updateEngineConfig({
    active_phase: phase,
    mode: phase === 1 ? "static" : "dynamic",
  });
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

  const recentAttempts = attempts.slice(0, 15).map((a) => {
    const roll = JSON.parse(a.rollJson) as RollResult;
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
      error_nodes: JSON.parse(a.errorNodesJson) as string[],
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
