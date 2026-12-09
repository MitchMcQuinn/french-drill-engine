import crypto from "crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "./index";
import {
  accessRequests,
  adaptiveRollRules,
  appUsers,
  drillAttempts,
  engineConfig,
  levels,
  nodes,
  nodeWeightHistory,
  gateRerolls,
  generationOutcomes,
  nullExercises,
  sharedDrills,
  usageDaily,
  viewerEngineConfig,
  viewerNodeStats,
} from "./schema";
import { applyLevelToNodes, getLevelById } from "@/lib/repo/levels";
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  canAssignRole,
  canManageUser,
  isAppRole,
  isBootstrapSuperAdmin,
  normalizeEmail,
  type AppRole,
} from "@/lib/access";
import {
  applyCatalogKeyFallbacks,
  catalogItemFromParts,
  type CatalogListItem,
} from "@/lib/catalog-ux";
import { rollMatchesEnabledNodes } from "@/lib/null-exercises";
import type { SharedDrillExportRow } from "@/lib/config-data-export";
import { sharedDrillCatalogKey, type SharedDrillRecord } from "@/lib/shared-catalog";
import type { GeneratedDrillPayload, VerbConjugationTable } from "@/lib/types";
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
import { familyForCategory } from "@/lib/analytics-timeline";
import {
  ADAPTIVE_RULE_HIT_THRESHOLD,
  ADAPTIVE_RULE_MAX_ACTIVE,
  candidateAdaptiveRuleFromReroll,
  explainAdaptiveRule,
} from "@/lib/adaptive-constraints";
import { practiceErrorLabel } from "@/lib/error-labels";
import { longestCorrectStreakFromAttempts } from "@/lib/practice-ux";
import { computeNextDynamicWeight } from "@/lib/engine/weighting";
import type {
  AdaptiveRollRuleRecord,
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

function loadViewerStatsMap(viewerId: string): Map<
  string,
  {
    dynamicWeight: number;
    attempts: number;
    errors: number;
    lastSeen: string | null;
    enabled: number | null;
    staticWeight: number | null;
  }
> {
  const db = getDb();
  const rows = db
    .select()
    .from(viewerNodeStats)
    .where(eq(viewerNodeStats.viewerId, viewerId))
    .all();
  return new Map(
    rows.map((row) => [
      row.nodeId,
      {
        dynamicWeight: row.dynamicWeight,
        attempts: row.attempts,
        errors: row.errors,
        lastSeen: row.lastSeen ?? null,
        enabled: row.enabled,
        staticWeight: row.staticWeight,
      },
    ])
  );
}

/** Global catalog with this viewer's enabled flags and adaptive weights. */
export function getAllNodesForViewer(
  viewerId: string,
  category?: NodeCategory,
  options?: { levelId?: string | null }
): NodeRecord[] {
  const base = getAllNodes(category);
  const overlaid = !viewerId
    ? base
    : (() => {
        const stats = loadViewerStatsMap(viewerId);
        return base.map((node) => overlayViewerNode(node, stats.get(node.node_id)));
      })();
  return applyLevelToNodes(overlaid, options?.levelId ?? null);
}

/** Resolve the allow-list Level for an email and apply it on top of viewer prefs. */
export function getAllNodesForViewerEmail(
  viewerId: string,
  email: string | null | undefined,
  category?: NodeCategory
): NodeRecord[] {
  const levelId = email ? getAppUserLevelId(email) : null;
  return getAllNodesForViewer(viewerId, category, { levelId });
}

function overlayViewerNode(
  node: NodeRecord,
  row:
    | {
        dynamicWeight: number;
        attempts: number;
        errors: number;
        lastSeen: string | null;
        enabled: number | null;
        staticWeight: number | null;
      }
    | undefined
): NodeRecord {
  if (!row) {
    return {
      ...node,
      config: { ...node.config, dynamic_weight: node.config.static_weight },
      stats: { attempts: 0, errors: 0, last_seen: null },
    };
  }
  return {
    ...node,
    config: {
      enabled: row.enabled == null ? node.config.enabled : Boolean(row.enabled),
      static_weight: row.staticWeight ?? node.config.static_weight,
      dynamic_weight: row.dynamicWeight,
    },
    stats: {
      attempts: row.attempts,
      errors: row.errors,
      last_seen: row.lastSeen,
    },
  };
}

export function getNodeForViewer(viewerId: string, nodeId: string): NodeRecord | null {
  const node = getNodeById(nodeId);
  if (!node) return null;
  if (!viewerId) return node;
  return overlayViewerNode(node, loadViewerStatsMap(viewerId).get(nodeId));
}

export function updateViewerNodePrefs(
  viewerId: string,
  nodeId: string,
  patch: { enabled?: boolean; static_weight?: number; dynamic_weight?: number }
): NodeRecord | null {
  const node = getNodeById(nodeId);
  if (!node) return null;
  const current = loadViewerStatsMap(viewerId).get(nodeId);
  const resolvedEnabled = current?.enabled == null ? node.config.enabled : Boolean(current.enabled);
  const enabledChanged = patch.enabled !== undefined && patch.enabled !== resolvedEnabled;
  const enabled =
    patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : (current?.enabled ?? null);
  const staticWeight =
    patch.static_weight !== undefined
      ? Math.max(0, Math.min(100, patch.static_weight))
      : (current?.staticWeight ?? null);
  const dynamicWeight =
    patch.dynamic_weight !== undefined
      ? Math.max(1, Math.min(100, patch.dynamic_weight))
      : (current?.dynamicWeight ?? node.config.static_weight);

  getDb()
    .insert(viewerNodeStats)
    .values({
      viewerId,
      nodeId,
      dynamicWeight,
      attempts: current?.attempts ?? 0,
      errors: current?.errors ?? 0,
      lastSeen: current?.lastSeen ?? null,
      enabled,
      staticWeight,
    })
    .onConflictDoUpdate({
      target: [viewerNodeStats.viewerId, viewerNodeStats.nodeId],
      set: {
        dynamicWeight,
        enabled,
        staticWeight,
      },
    })
    .run();

  if (enabledChanged) {
    const attempts = current?.attempts ?? 0;
    const errors = current?.errors ?? 0;
    getDb()
      .insert(nodeWeightHistory)
      .values({
        viewerId,
        nodeId,
        dynamicWeight,
        errorRate: attempts > 0 ? errors / attempts : 0,
        eventType: patch.enabled ? "enabled" : "disabled",
        createdAt: new Date().toISOString(),
      })
      .run();
  }

  return getNodeForViewer(viewerId, nodeId);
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

export function getEngineConfigForViewer(viewerId: string): EngineConfigRecord {
  const defaults = getEngineConfig();
  if (!viewerId) return defaults;
  const row = getDb()
    .select()
    .from(viewerEngineConfig)
    .where(eq(viewerEngineConfig.viewerId, viewerId))
    .get();
  if (!row) return defaults;
  const floor = clampFloorPct(row.dynamicFloorPct);
  return {
    ...defaults,
    dynamic_floor_pct: floor,
    dynamic_ceiling_pct: clampCeilingPct(row.dynamicCeilingPct, floor),
    decay_alpha: clampAdaptationAlpha(row.decayAlpha),
    updated_at: row.updatedAt,
  };
}

export function updateEngineConfigForViewer(
  viewerId: string,
  patch: {
    dynamic_floor_pct?: number;
    dynamic_ceiling_pct?: number;
    decay_alpha?: number;
  }
): EngineConfigRecord {
  const current = getEngineConfigForViewer(viewerId);
  const now = new Date().toISOString();
  const nextFloor = clampFloorPct(patch.dynamic_floor_pct ?? current.dynamic_floor_pct);
  const nextCeiling = clampCeilingPct(
    patch.dynamic_ceiling_pct ?? current.dynamic_ceiling_pct,
    nextFloor
  );
  const nextAlpha = clampAdaptationAlpha(patch.decay_alpha ?? current.decay_alpha);
  getDb()
    .insert(viewerEngineConfig)
    .values({
      viewerId,
      dynamicFloorPct: nextFloor,
      dynamicCeilingPct: nextCeiling,
      decayAlpha: nextAlpha,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: viewerEngineConfig.viewerId,
      set: {
        dynamicFloorPct: nextFloor,
        dynamicCeilingPct: nextCeiling,
        decayAlpha: nextAlpha,
        updatedAt: now,
      },
    })
    .run();
  return getEngineConfigForViewer(viewerId);
}

export function resetViewerPractice(viewerId: string): void {
  const db = getDb();
  db.delete(viewerNodeStats).where(eq(viewerNodeStats.viewerId, viewerId)).run();
  db.delete(viewerEngineConfig).where(eq(viewerEngineConfig.viewerId, viewerId)).run();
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
  viewerId?: string;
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

  const viewerStats = params.viewerId ? loadViewerStatsMap(params.viewerId) : null;

  const processNode = (nodeId: string, hadError: boolean) => {
    const node = getNodeById(nodeId);
    if (!node) return;

    const current = params.viewerId
      ? viewerStats?.get(nodeId)
      : {
          dynamicWeight: node.config.dynamic_weight,
          attempts: node.stats.attempts,
          errors: node.stats.errors,
          lastSeen: node.stats.last_seen,
          enabled: null,
          staticWeight: null,
        };
    const beforeWeight = current?.dynamicWeight ?? node.config.static_weight;
    const nextAttempts = (current?.attempts ?? 0) + 1;
    const nextErrors = (current?.errors ?? 0) + (hadError ? 1 : 0);
    const nextDynamic = computeNextDynamicWeight({
      currentDynamicWeight: beforeWeight,
      attempts: nextAttempts,
      errors: nextErrors,
      hadError,
      alpha: params.decayAlpha,
    });

    if (params.viewerId) {
      db.insert(viewerNodeStats)
        .values({
          viewerId: params.viewerId,
          nodeId,
          dynamicWeight: nextDynamic,
          attempts: nextAttempts,
          errors: nextErrors,
          lastSeen: now,
        })
        .onConflictDoUpdate({
          target: [viewerNodeStats.viewerId, viewerNodeStats.nodeId],
          set: {
            dynamicWeight: nextDynamic,
            attempts: nextAttempts,
            errors: nextErrors,
            lastSeen: now,
          },
        })
        .run();
      viewerStats?.set(nodeId, {
        dynamicWeight: nextDynamic,
        attempts: nextAttempts,
        errors: nextErrors,
        lastSeen: now,
        enabled: current?.enabled ?? null,
        staticWeight: current?.staticWeight ?? null,
      });
    } else {
      db.update(nodes)
        .set({
          attempts: node.stats.attempts + 1,
          errors: node.stats.errors + (hadError ? 1 : 0),
          dynamicWeight: nextDynamic,
          lastSeen: now,
        })
        .where(eq(nodes.nodeId, nodeId))
        .run();
    }

    db.insert(nodeWeightHistory)
      .values({
        viewerId: params.viewerId ?? "",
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
      before: Number((params.viewerId ? beforeWeight : node.config.dynamic_weight).toFixed(1)),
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
  countsForStreak?: boolean;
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
      feedbackSummaryEn: params.grade.feedback_summary_en?.trim() ?? "",
      errorNodesJson: JSON.stringify(params.grade.error_nodes),
      masteredNodesJson: JSON.stringify(params.grade.mastered_nodes),
      modeUsed: params.roll.mode_used,
      countsForStreak: params.countsForStreak !== false,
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
  feedbackSummaryEn: string;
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
      feedbackSummaryEn: row.feedbackSummaryEn ?? "",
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
  const allNodes = viewerId ? getAllNodesForViewer(viewerId) : getAllNodes();
  const attempts = viewerId
    ? db
        .select()
        .from(drillAttempts)
        .where(eq(drillAttempts.viewerId, viewerId))
        .orderBy(desc(drillAttempts.createdAt))
        .all()
    : [];

  const history = viewerId
    ? db
        .select()
        .from(nodeWeightHistory)
        .where(eq(nodeWeightHistory.viewerId, viewerId))
        .orderBy(asc(nodeWeightHistory.id))
        .all()
    : [];

  const guardrails = getEngineConfigForViewer(viewerId);
  const totalAttempts = attempts.length;
  const totalCorrect = attempts.filter((a) => a.isCorrect).length;
  const accuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;

  // Group history per node (oldest -> newest)
  const historyByNode: Record<string, Array<{ dynamic_weight: number; error_rate: number; event_type: string; created_at: string }>> = {};
  for (const h of history) {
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
    streaks: {
      longest: longestCorrectStreakFromAttempts(
        attempts.map((a) => ({
          is_correct: Boolean(a.isCorrect),
          created_at: a.createdAt,
          counts_for_streak: a.countsForStreak !== false,
        }))
      ),
    },
    timeline: {
      nodes: allNodes.map((n) => ({
        node_id: n.node_id,
        category: n.category,
        lemma: n.lemma,
        family: familyForCategory(n.category),
        current_weight: Number(n.config.dynamic_weight.toFixed(1)),
        enabled: n.config.enabled,
      })),
      events: history.map((h) => ({
        id: h.id,
        node_id: h.nodeId,
        created_at: h.createdAt,
        dynamic_weight: Number(h.dynamicWeight.toFixed(1)),
        event_type: h.eventType,
      })),
      floorPct: guardrails.dynamic_floor_pct,
      ceilingPct: guardrails.dynamic_ceiling_pct,
    },
  };
}

function ensureBootstrapSuperAdmin(): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .select()
    .from(appUsers)
    .where(eq(appUsers.email, BOOTSTRAP_SUPER_ADMIN_EMAIL))
    .get();
  if (existing) {
    if (existing.role !== "super_admin") {
      db.update(appUsers)
        .set({ role: "super_admin", updatedAt: now })
        .where(eq(appUsers.email, BOOTSTRAP_SUPER_ADMIN_EMAIL))
        .run();
    }
    return;
  }
  db.insert(appUsers)
    .values({
      email: BOOTSTRAP_SUPER_ADMIN_EMAIL,
      name: "Mitch",
      role: "super_admin",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .run();
}

export function resolveAppRole(email: string): AppRole | null {
  ensureBootstrapSuperAdmin();
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  if (isBootstrapSuperAdmin(normalized)) return "super_admin";
  const row = getDb().select().from(appUsers).where(eq(appUsers.email, normalized)).get();
  if (!row || !isAppRole(row.role)) return null;
  return row.role;
}

export type AppUserRecord = {
  email: string;
  name: string;
  role: AppRole;
  levelId: string | null;
  levelName: string | null;
  createdAt: string;
};

function resolveLevelName(levelId: string | null | undefined): string | null {
  if (!levelId) return null;
  const row = getDb().select().from(levels).where(eq(levels.id, levelId)).get();
  return row?.name ?? null;
}

function normalizeAssignedLevelId(levelId: string | null): string | null {
  if (levelId === null) return null;
  const trimmed = levelId.trim();
  if (!trimmed) return null;
  if (!getLevelById(trimmed)) throw new Error("That level does not exist.");
  return trimmed;
}

export function getAppUserLevelId(email: string): string | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  if (isBootstrapSuperAdmin(normalized)) return null;
  const row = getDb().select().from(appUsers).where(eq(appUsers.email, normalized)).get();
  return row?.levelId ?? null;
}

export function listAppUsers(): AppUserRecord[] {
  ensureBootstrapSuperAdmin();
  return getDb()
    .select()
    .from(appUsers)
    .all()
    .map((row) => ({
      email: row.email,
      name: row.name,
      role: isAppRole(row.role) ? row.role : "user",
      levelId: row.levelId ?? null,
      levelName: resolveLevelName(row.levelId),
      createdAt: row.createdAt,
    }))
    .sort((a, b) => a.email.localeCompare(b.email));
}

export function upsertAppUser(params: {
  actorRole: AppRole;
  email: string;
  name?: string;
  role: AppRole;
  /** Pass null to clear; omit to leave unchanged on update. */
  levelId?: string | null;
}): AppUserRecord {
  ensureBootstrapSuperAdmin();
  const email = normalizeEmail(params.email);
  if (!email || !email.includes("@")) {
    throw new Error("Enter a valid email.");
  }
  if (!canAssignRole(params.actorRole, params.role)) {
    throw new Error("You cannot assign that role.");
  }
  const existing = getDb().select().from(appUsers).where(eq(appUsers.email, email)).get();
  const currentRole: AppRole = existing && isAppRole(existing.role) ? existing.role : "user";
  if (existing && !canManageUser(params.actorRole, email, currentRole)) {
    throw new Error("You cannot change that account.");
  }
  if (isBootstrapSuperAdmin(email) && params.role !== "super_admin") {
    throw new Error("The bootstrap super admin cannot be changed.");
  }
  const now = new Date().toISOString();
  const name = params.name?.trim() || existing?.name || email;
  const nextLevelId =
    params.levelId === undefined
      ? (existing?.levelId ?? null)
      : normalizeAssignedLevelId(params.levelId);
  // Bootstrap SA stays customizable (no level lock).
  const levelId = isBootstrapSuperAdmin(email) ? null : nextLevelId;

  if (existing) {
    getDb()
      .update(appUsers)
      .set({ role: params.role, name, levelId, updatedAt: now })
      .where(eq(appUsers.email, email))
      .run();
  } else {
    getDb()
      .insert(appUsers)
      .values({
        email,
        name,
        role: params.role,
        levelId,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  return {
    email,
    name,
    role: params.role,
    levelId,
    levelName: resolveLevelName(levelId),
    createdAt: existing?.createdAt ?? now,
  };
}

export function removeAppUser(params: { actorRole: AppRole; email: string }): boolean {
  ensureBootstrapSuperAdmin();
  const email = normalizeEmail(params.email);
  const existing = getDb().select().from(appUsers).where(eq(appUsers.email, email)).get();
  if (!existing) return false;
  const currentRole: AppRole = isAppRole(existing.role) ? existing.role : "user";
  if (!canManageUser(params.actorRole, email, currentRole)) {
    throw new Error("You cannot remove that account.");
  }
  getDb().delete(appUsers).where(eq(appUsers.email, email)).run();
  return true;
}

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "denied"] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

export type AccessRequestRecord = {
  email: string;
  name: string;
  status: AccessRequestStatus;
  createdAt: string;
  updatedAt: string;
  reviewedBy: string | null;
};

function rowToAccessRequest(row: typeof accessRequests.$inferSelect): AccessRequestRecord {
  const status = ACCESS_REQUEST_STATUSES.includes(row.status as AccessRequestStatus)
    ? (row.status as AccessRequestStatus)
    : "pending";
  return {
    email: row.email,
    name: row.name,
    status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    reviewedBy: row.reviewedBy ?? null,
  };
}

export function getAccessRequest(email: string): AccessRequestRecord | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const row = getDb().select().from(accessRequests).where(eq(accessRequests.email, normalized)).get();
  return row ? rowToAccessRequest(row) : null;
}

export function listAccessRequests(): AccessRequestRecord[] {
  const rank: Record<AccessRequestStatus, number> = { pending: 0, denied: 1, approved: 2 };
  return getDb()
    .select()
    .from(accessRequests)
    .all()
    .map(rowToAccessRequest)
    .sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function submitAccessRequest(params: { email: string; name: string }): AccessRequestRecord {
  const email = normalizeEmail(params.email);
  const name = params.name.trim();
  if (!email || !email.includes("@")) throw new Error("Sign in with Google first.");
  if (name.length < 1 || name.length > 80) throw new Error("Enter your name.");
  if (resolveAppRole(email)) throw new Error("This account already has access.");

  const now = new Date().toISOString();
  const existing = getAccessRequest(email);
  if (existing?.status === "pending") {
    getDb()
      .update(accessRequests)
      .set({ name, updatedAt: now })
      .where(eq(accessRequests.email, email))
      .run();
    return getAccessRequest(email)!;
  }

  if (existing) {
    getDb()
      .update(accessRequests)
      .set({ name, status: "pending", updatedAt: now, reviewedBy: null })
      .where(eq(accessRequests.email, email))
      .run();
    return getAccessRequest(email)!;
  }

  getDb()
    .insert(accessRequests)
    .values({
      email,
      name,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getAccessRequest(email)!;
}

export function reviewAccessRequest(params: {
  actorRole: AppRole;
  actorEmail: string;
  email: string;
  action: "approve" | "deny";
  levelId?: string | null;
}): AccessRequestRecord {
  const email = normalizeEmail(params.email);
  const existing = getAccessRequest(email);
  if (!existing) throw new Error("No request found for that email.");
  const now = new Date().toISOString();
  if (params.action === "approve") {
    upsertAppUser({
      actorRole: params.actorRole,
      email,
      name: existing.name,
      role: "user",
      levelId: params.levelId === undefined ? null : params.levelId,
    });
    getDb()
      .update(accessRequests)
      .set({
        status: "approved",
        updatedAt: now,
        reviewedBy: params.actorEmail,
      })
      .where(eq(accessRequests.email, email))
      .run();
  } else {
    getDb()
      .update(accessRequests)
      .set({
        status: "denied",
        updatedAt: now,
        reviewedBy: params.actorEmail,
      })
      .where(eq(accessRequests.email, email))
      .run();
  }
  return getAccessRequest(email)!;
}

export function getSharedDrill(catalogKey: string): SharedDrillRecord | null {
  const row = getDb().select().from(sharedDrills).where(eq(sharedDrills.catalogKey, catalogKey)).get();
  if (!row) return null;
  let roll: RollResult | null = null;
  let prompt: PromptRenderOutput | null = null;
  let conjugationTable: VerbConjugationTable | null = null;
  try {
    if (row.rollJson) roll = JSON.parse(row.rollJson) as RollResult;
  } catch {
    roll = null;
  }
  try {
    if (row.promptJson) prompt = JSON.parse(row.promptJson) as PromptRenderOutput;
  } catch {
    prompt = null;
  }
  try {
    if (row.conjugationTableJson) {
      conjugationTable = JSON.parse(row.conjugationTableJson) as VerbConjugationTable;
    }
  } catch {
    conjugationTable = null;
  }
  return {
    catalogKey: row.catalogKey,
    roll,
    prompt,
    conjugationTable,
    approved: Boolean(row.approved),
  };
}

function parseCatalogJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Drop stub rows that were never Natural-French approved. */
export function purgeUnapprovedSharedDrills(): number {
  const result = getDb()
    .delete(sharedDrills)
    .where(eq(sharedDrills.approved, false))
    .run();
  return Number(result.changes ?? 0);
}

export function listSharedCatalogItems(): CatalogListItem[] {
  const rows = getDb()
    .select()
    .from(sharedDrills)
    .where(eq(sharedDrills.approved, true))
    .orderBy(desc(sharedDrills.updatedAt))
    .all();
  return rows.map((row) =>
    applyCatalogKeyFallbacks(
      catalogItemFromParts({
        catalog_key: row.catalogKey,
        approved: Boolean(row.approved),
        approved_by: row.approvedBy ?? null,
        created_at: row.createdAt,
        updated_at: row.updatedAt,
        roll: parseCatalogJson<RollResult>(row.rollJson),
        prompt: parseCatalogJson<PromptRenderOutput>(row.promptJson),
      }),
      (nodeId) => (nodeId ? getNodeById(nodeId)?.lemma ?? "" : "")
    )
  );
}

/** Full shared_drills dump for super-admin config export (no UI facet limit). */
export function listSharedDrillsForExport(): SharedDrillExportRow[] {
  const rows = getDb()
    .select()
    .from(sharedDrills)
    .orderBy(desc(sharedDrills.updatedAt))
    .all();
  return rows.map((row) => ({
    catalog_key: row.catalogKey,
    approved: Boolean(row.approved),
    approved_by: row.approvedBy ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    roll: parseCatalogJson<RollResult>(row.rollJson),
    prompt: parseCatalogJson<PromptRenderOutput>(row.promptJson),
    conjugation_table: parseCatalogJson<VerbConjugationTable>(row.conjugationTableJson),
  }));
}

export function getApprovedSharedDrill(roll: RollResult): SharedDrillRecord | null {
  const entry = getSharedDrill(sharedDrillCatalogKey(roll));
  if (!entry?.approved || !entry.roll || !entry.prompt) return null;
  return entry;
}

/**
 * Cache a conjugation table only on an already-approved catalog entry.
 * Never create pending/stub catalog rows from grading alone.
 */
export function saveSharedDrillConjugationTable(
  roll: RollResult,
  table: VerbConjugationTable
): void {
  const db = getDb();
  const catalogKey = sharedDrillCatalogKey(roll);
  const now = new Date().toISOString();
  const existing = db.select().from(sharedDrills).where(eq(sharedDrills.catalogKey, catalogKey)).get();
  if (!existing?.approved) return;
  db.update(sharedDrills)
    .set({ conjugationTableJson: JSON.stringify(table), updatedAt: now })
    .where(eq(sharedDrills.catalogKey, catalogKey))
    .run();
}

export function approveSharedDrill(params: {
  roll: RollResult;
  prompt: PromptRenderOutput;
  conjugationTable?: VerbConjugationTable | null;
  approvedBy: string;
}): void {
  const db = getDb();
  const catalogKey = sharedDrillCatalogKey(params.roll);
  const now = new Date().toISOString();
  const existing = db.select().from(sharedDrills).where(eq(sharedDrills.catalogKey, catalogKey)).get();
  const tableJson =
    params.conjugationTable != null
      ? JSON.stringify(params.conjugationTable)
      : existing?.conjugationTableJson ?? null;
  if (existing) {
    db.update(sharedDrills)
      .set({
        rollJson: JSON.stringify(params.roll),
        promptJson: JSON.stringify(params.prompt),
        conjugationTableJson: tableJson,
        approved: true,
        approvedBy: params.approvedBy,
        updatedAt: now,
      })
      .where(eq(sharedDrills.catalogKey, catalogKey))
      .run();
    return;
  }
  db.insert(sharedDrills)
    .values({
      catalogKey,
      rollJson: JSON.stringify(params.roll),
      promptJson: JSON.stringify(params.prompt),
      conjugationTableJson: tableJson,
      approved: true,
      approvedBy: params.approvedBy,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

export const DAILY_UNCACHED_GENERATE_LIMIT = 40;
export const DAILY_GRADE_LIMIT = 120;

function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function loadUsageRow(viewerId: string, day: string) {
  return getDb()
    .select()
    .from(usageDaily)
    .where(and(eq(usageDaily.viewerId, viewerId), eq(usageDaily.day, day)))
    .get();
}

export function consumeDailyUncachedGenerate(viewerId: string, now = new Date()): boolean {
  const db = getDb();
  const day = utcDay(now);
  const row = loadUsageRow(viewerId, day);
  if ((row?.uncachedGenerates ?? 0) >= DAILY_UNCACHED_GENERATE_LIMIT) return false;
  if (row) {
    db.update(usageDaily)
      .set({ uncachedGenerates: row.uncachedGenerates + 1 })
      .where(and(eq(usageDaily.viewerId, viewerId), eq(usageDaily.day, day)))
      .run();
    return true;
  }
  db.insert(usageDaily)
    .values({ viewerId, day, uncachedGenerates: 1, grades: 0 })
    .run();
  return true;
}

export function consumeDailyGrade(viewerId: string, now = new Date()): boolean {
  const db = getDb();
  const day = utcDay(now);
  const row = loadUsageRow(viewerId, day);
  if ((row?.grades ?? 0) >= DAILY_GRADE_LIMIT) return false;
  if (row) {
    db.update(usageDaily)
      .set({ grades: row.grades + 1 })
      .where(and(eq(usageDaily.viewerId, viewerId), eq(usageDaily.day, day)))
      .run();
    return true;
  }
  db.insert(usageDaily)
    .values({ viewerId, day, uncachedGenerates: 0, grades: 1 })
    .run();
  return true;
}

export class DailyGenerateLimitError extends Error {
  constructor() {
    super("Daily uncached generation limit reached");
    this.name = "DailyGenerateLimitError";
  }
}

export type GateRerollRecord = {
  id: string;
  created_at: string;
  catalog_key: string;
  attempt: number;
  max_attempts: number;
  reason: string;
  will_reroll: boolean;
  verb: string;
  tense: string;
  clause_form: string;
  frame: string;
  subject: string;
  complement: string;
  line1_prompt: string;
  expected_line1: string;
  expected_line2: string;
  llm_provider: string;
  roll: RollResult | null;
  prompt: PromptRenderOutput | null;
  viewer_id: string;
  /** True when this denial created a permanent combination ban. */
  ban_applied: boolean;
  ban_kind: string | null;
  ban_id: string | null;
  ban_label: string;
};

function adaptiveRollRuleFromRow(row: typeof adaptiveRollRules.$inferSelect): AdaptiveRollRuleRecord {
  return {
    rule_key: row.ruleKey,
    kind: row.kind as AdaptiveRollRuleRecord["kind"],
    frame_code: row.frameCode,
    verb_node_id: row.verbNodeId,
    verb: row.verb,
    noun_node_id: row.nounNodeId,
    noun: row.noun,
    reason_family: row.reasonFamily,
    trigger_reason: row.triggerReason,
    hit_count: row.hitCount,
    active: Boolean(row.active),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    activated_at: row.activatedAt ?? null,
    last_seen_catalog_key: row.lastSeenCatalogKey,
    viewer_id: row.viewerId,
  };
}

function trimActiveAdaptiveRulePool(maxActive = ADAPTIVE_RULE_MAX_ACTIVE): void {
  const activeRows = getDb()
    .select()
    .from(adaptiveRollRules)
    .where(eq(adaptiveRollRules.active, true))
    .orderBy(desc(adaptiveRollRules.updatedAt))
    .all();
  if (activeRows.length <= maxActive) return;
  for (const row of activeRows.slice(maxActive)) {
    getDb()
      .update(adaptiveRollRules)
      .set({ active: false })
      .where(eq(adaptiveRollRules.ruleKey, row.ruleKey))
      .run();
  }
}

export function recordAdaptiveRollRuleHit(params: {
  reason: string;
  catalogKey: string;
  roll: RollResult;
  viewerId?: string;
}): AdaptiveRollRuleRecord | null {
  const candidate = candidateAdaptiveRuleFromReroll({
    reason: params.reason,
    roll: params.roll,
  });
  if (!candidate) return null;

  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .select()
    .from(adaptiveRollRules)
    .where(eq(adaptiveRollRules.ruleKey, candidate.ruleKey))
    .get();
  const nextHitCount = (existing?.hitCount ?? 0) + 1;
  const shouldActivate = Boolean(existing?.active) || nextHitCount >= ADAPTIVE_RULE_HIT_THRESHOLD;
  const activatedAt = existing?.activatedAt ?? (shouldActivate ? now : null);

  db.insert(adaptiveRollRules)
    .values({
      ruleKey: candidate.ruleKey,
      kind: candidate.kind,
      frameCode: candidate.frameCode,
      verbNodeId: candidate.verbNodeId,
      verb: candidate.verb,
      nounNodeId: candidate.nounNodeId,
      noun: candidate.noun,
      reasonFamily: candidate.reasonFamily,
      triggerReason: candidate.triggerReason,
      hitCount: nextHitCount,
      active: shouldActivate,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      activatedAt,
      lastSeenCatalogKey: params.catalogKey,
      viewerId: params.viewerId ?? existing?.viewerId ?? "",
    })
    .onConflictDoUpdate({
      target: adaptiveRollRules.ruleKey,
      set: {
        hitCount: nextHitCount,
        active: shouldActivate,
        triggerReason: candidate.triggerReason,
        updatedAt: now,
        activatedAt,
        lastSeenCatalogKey: params.catalogKey,
        viewerId: params.viewerId ?? existing?.viewerId ?? "",
      },
    })
    .run();

  if (shouldActivate) trimActiveAdaptiveRulePool();

  const saved = db
    .select()
    .from(adaptiveRollRules)
    .where(eq(adaptiveRollRules.ruleKey, candidate.ruleKey))
    .get();
  return saved ? adaptiveRollRuleFromRow(saved) : null;
}

export function listAdaptiveRollRules(params?: {
  activeOnly?: boolean;
  limit?: number;
}): AdaptiveRollRuleRecord[] {
  const limit = Math.max(1, Math.min(params?.limit ?? 100, 500));
  const query = getDb().select().from(adaptiveRollRules);
  const rows = params?.activeOnly
    ? query
        .where(eq(adaptiveRollRules.active, true))
        .orderBy(desc(adaptiveRollRules.updatedAt))
        .limit(limit)
        .all()
    : query.orderBy(desc(adaptiveRollRules.updatedAt)).limit(limit).all();
  return rows.map(adaptiveRollRuleFromRow);
}

export function disableAdaptiveRollRule(ruleKey: string): AdaptiveRollRuleRecord | null {
  if (!ruleKey.trim()) return null;
  const now = new Date().toISOString();
  getDb()
    .update(adaptiveRollRules)
    .set({ active: false, updatedAt: now })
    .where(eq(adaptiveRollRules.ruleKey, ruleKey))
    .run();
  const row = getDb()
    .select()
    .from(adaptiveRollRules)
    .where(eq(adaptiveRollRules.ruleKey, ruleKey))
    .get();
  return row ? adaptiveRollRuleFromRow(row) : null;
}

export function clearActiveAdaptiveRollRules(): number {
  const activeRows = getDb()
    .select({ ruleKey: adaptiveRollRules.ruleKey })
    .from(adaptiveRollRules)
    .where(eq(adaptiveRollRules.active, true))
    .all();
  if (activeRows.length === 0) return 0;
  const now = new Date().toISOString();
  for (const row of activeRows) {
    getDb()
      .update(adaptiveRollRules)
      .set({ active: false, updatedAt: now })
      .where(eq(adaptiveRollRules.ruleKey, row.ruleKey))
      .run();
  }
  return activeRows.length;
}

function rollMetaLabel(node: { lemma?: string; metadata?: Record<string, unknown> } | null) {
  if (!node) return "";
  const label = typeof node.metadata?.label === "string" ? node.metadata.label.trim() : "";
  return label || node.lemma?.trim() || "";
}

export function isNullExerciseKey(catalogKey: string): boolean {
  if (!catalogKey) return false;
  const row = getDb()
    .select({ catalogKey: nullExercises.catalogKey })
    .from(nullExercises)
    .where(eq(nullExercises.catalogKey, catalogKey))
    .get();
  return Boolean(row);
}

export function recordNullExercise(params: {
  catalogKey: string;
  reason: string;
  line1Prompt?: string;
  verb?: string;
  subject?: string;
}): void {
  const key = params.catalogKey.trim();
  if (!key) return;
  const now = new Date().toISOString();
  const reason = params.reason.trim() || "unspecified";
  const existing = getDb()
    .select()
    .from(nullExercises)
    .where(eq(nullExercises.catalogKey, key))
    .get();
  if (existing) {
    getDb()
      .update(nullExercises)
      .set({
        reason,
        updatedAt: now,
        hitCount: existing.hitCount + 1,
        line1Prompt: params.line1Prompt ?? existing.line1Prompt,
        verb: params.verb ?? existing.verb,
        subject: params.subject ?? existing.subject,
      })
      .where(eq(nullExercises.catalogKey, key))
      .run();
    return;
  }
  getDb()
    .insert(nullExercises)
    .values({
      catalogKey: key,
      reason,
      createdAt: now,
      updatedAt: now,
      hitCount: 1,
      line1Prompt: params.line1Prompt ?? "",
      verb: params.verb ?? "",
      subject: params.subject ?? "",
    })
    .run();
}

export function recordGateReroll(params: {
  attempt: number;
  maxAttempts: number;
  reason: string;
  willReroll: boolean;
  roll: RollResult;
  prompt: PromptRenderOutput;
  llmProvider: string;
  viewerId?: string;
  ban?: {
    id: string;
    kind: string;
    label: string;
  } | null;
}): GateRerollRecord {
  const id = `reroll_${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const catalogKey = sharedDrillCatalogKey(params.roll);
  const reason = params.reason.trim() || "unspecified";
  const banApplied = Boolean(params.ban?.id);
  const banKind = params.ban?.kind ?? null;
  const banId = params.ban?.id ?? null;
  const banLabel = params.ban?.label?.trim() ?? "";

  getDb()
    .insert(gateRerolls)
    .values({
      id,
      createdAt,
      catalogKey,
      attempt: params.attempt,
      maxAttempts: params.maxAttempts,
      reason,
      willReroll: params.willReroll,
      verb: params.roll.verb.lemma ?? "",
      tense: rollMetaLabel(params.roll.tense_mood),
      clauseForm: rollMetaLabel(params.roll.clause_form),
      frame: rollMetaLabel(params.roll.syntactic_frame),
      subject: params.roll.subject.lemma ?? "",
      complement: params.roll.complement_phrase ?? params.roll.complement_noun?.lemma ?? "",
      line1Prompt: params.prompt.line1_prompt ?? "",
      expectedLine1: params.prompt.expected_line1_canonical ?? "",
      expectedLine2: params.prompt.expected_line2_canonical ?? "",
      llmProvider: params.llmProvider,
      rollJson: JSON.stringify(params.roll),
      promptJson: JSON.stringify(params.prompt),
      viewerId: params.viewerId ?? "",
      banApplied,
      banKind,
      banId,
      banLabel,
    })
    .run();

  // Skip registering forced QA denials as permanent null keys.
  if (reason !== "forced_deny") {
    recordNullExercise({
      catalogKey,
      reason,
      line1Prompt: params.prompt.line1_prompt ?? "",
      verb: params.roll.verb.lemma ?? "",
      subject: params.roll.subject.lemma ?? "",
    });
    const adaptive = recordAdaptiveRollRuleHit({
      reason,
      catalogKey,
      roll: params.roll,
      viewerId: params.viewerId ?? "",
    });
    if (adaptive?.active) {
      console.info("[adaptive-constraints] active", {
        rule_key: adaptive.rule_key,
        hit_count: adaptive.hit_count,
        explanation: explainAdaptiveRule(adaptive),
      });
    }
  }

  return {
    id,
    created_at: createdAt,
    catalog_key: catalogKey,
    attempt: params.attempt,
    max_attempts: params.maxAttempts,
    reason,
    will_reroll: params.willReroll,
    verb: params.roll.verb.lemma ?? "",
    tense: rollMetaLabel(params.roll.tense_mood),
    clause_form: rollMetaLabel(params.roll.clause_form),
    frame: rollMetaLabel(params.roll.syntactic_frame),
    subject: params.roll.subject.lemma ?? "",
    complement: params.roll.complement_phrase ?? params.roll.complement_noun?.lemma ?? "",
    line1_prompt: params.prompt.line1_prompt ?? "",
    expected_line1: params.prompt.expected_line1_canonical ?? "",
    expected_line2: params.prompt.expected_line2_canonical ?? "",
    llm_provider: params.llmProvider,
    roll: params.roll,
    prompt: params.prompt,
    viewer_id: params.viewerId ?? "",
    ban_applied: banApplied,
    ban_kind: banKind,
    ban_id: banId,
    ban_label: banLabel,
  };
}

function gateRerollFromRow(row: typeof gateRerolls.$inferSelect): GateRerollRecord {
  return {
    id: row.id,
    created_at: row.createdAt,
    catalog_key: row.catalogKey ?? "",
    attempt: row.attempt,
    max_attempts: row.maxAttempts,
    reason: row.reason,
    will_reroll: Boolean(row.willReroll),
    verb: row.verb,
    tense: row.tense,
    clause_form: row.clauseForm,
    frame: row.frame,
    subject: row.subject,
    complement: row.complement,
    line1_prompt: row.line1Prompt,
    expected_line1: row.expectedLine1,
    expected_line2: row.expectedLine2,
    llm_provider: row.llmProvider,
    roll: parseCatalogJson<RollResult>(row.rollJson),
    prompt: parseCatalogJson<PromptRenderOutput>(row.promptJson),
    viewer_id: row.viewerId,
    ban_applied: Boolean(row.banApplied),
    ban_kind: row.banKind ?? null,
    ban_id: row.banId ?? null,
    ban_label: row.banLabel ?? "",
  };
}

export type GenerationOutcomeRecord = {
  id: string;
  created_at: string;
  viewer_id: string;
  outcome: "approve" | "catalog_fallback" | "retry_cap";
  attempts: number;
  reroll_count: number;
  llm_provider: string;
  verb: string;
};

export function recordGenerationOutcome(params: {
  outcome: "approve" | "catalog_fallback" | "retry_cap";
  attempts: number;
  llmProvider: string;
  verb?: string;
  viewerId?: string;
}): GenerationOutcomeRecord {
  const id = `gen_${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const rerollCount = Math.max(0, params.attempts - 1);
  getDb()
    .insert(generationOutcomes)
    .values({
      id,
      createdAt,
      viewerId: params.viewerId ?? "",
      outcome: params.outcome,
      attempts: Math.max(1, params.attempts),
      rerollCount,
      llmProvider: params.llmProvider ?? "",
      verb: params.verb ?? "",
    })
    .run();
  return {
    id,
    created_at: createdAt,
    viewer_id: params.viewerId ?? "",
    outcome: params.outcome,
    attempts: Math.max(1, params.attempts),
    reroll_count: rerollCount,
    llm_provider: params.llmProvider ?? "",
    verb: params.verb ?? "",
  };
}

export function listGenerationOutcomes(limit = 1000): GenerationOutcomeRecord[] {
  const rows = getDb()
    .select()
    .from(generationOutcomes)
    .orderBy(desc(generationOutcomes.createdAt))
    .limit(Math.max(1, Math.min(limit, 5000)))
    .all();
  return rows.map((row) => ({
    id: row.id,
    created_at: row.createdAt,
    viewer_id: row.viewerId,
    outcome: row.outcome as "approve" | "catalog_fallback" | "retry_cap",
    attempts: row.attempts,
    reroll_count: row.rerollCount,
    llm_provider: row.llmProvider,
    verb: row.verb,
  }));
}

export function listGateRerolls(limit = 200): GateRerollRecord[] {
  const rows = getDb()
    .select()
    .from(gateRerolls)
    .orderBy(desc(gateRerolls.createdAt))
    .limit(Math.max(1, Math.min(limit, 500)))
    .all();
  return rows.map(gateRerollFromRow);
}

/** Full gate_rerolls dump for super-admin config export. */
export function listGateRerollsForExport(): GateRerollRecord[] {
  const rows = getDb()
    .select()
    .from(gateRerolls)
    .orderBy(desc(gateRerolls.createdAt))
    .all();
  return rows.map(gateRerollFromRow);
}

/**
 * After three null rolls, serve an approved saved drill whose nodes are still
 * enabled in the learner's grammar / lexicon configuration.
 */
export function pickApprovedCatalogDrillForConfig(
  nodes: NodeRecord[],
  opts?: { excludeCatalogKeys?: ReadonlySet<string>; rng?: () => number }
): GeneratedDrillPayload | null {
  const enabled = new Set(nodes.filter((n) => n.config.enabled).map((n) => n.node_id));
  const exclude = opts?.excludeCatalogKeys ?? new Set<string>();
  const rows = getDb()
    .select()
    .from(sharedDrills)
    .where(eq(sharedDrills.approved, true))
    .orderBy(desc(sharedDrills.updatedAt))
    .all();

  const matches: GeneratedDrillPayload[] = [];
  for (const row of rows) {
    if (exclude.has(row.catalogKey)) continue;
    const roll = parseCatalogJson<RollResult>(row.rollJson);
    const prompt = parseCatalogJson<PromptRenderOutput>(row.promptJson);
    if (!roll || !prompt) continue;
    if (!rollMatchesEnabledNodes(roll, enabled)) continue;
    matches.push({
      roll,
      prompt,
      llm_provider: "catalog",
    });
  }
  if (matches.length === 0) return null;
  const rng = opts?.rng ?? Math.random;
  const index = Math.min(matches.length - 1, Math.max(0, Math.floor(rng() * matches.length)));
  return matches[index]!;
}
