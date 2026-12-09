import crypto from "crypto";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { appUsers, levelNodes, levels, nodes } from "@/db/schema";
import {
  applyLevelEnabledOverlay,
  isLevelConfigCategory,
  type LevelNodeEnabledMap,
} from "@/lib/levels-ux";
import type { NodeRecord } from "@/lib/types";

export type LevelRecord = {
  id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  enabled_count: number;
  total_count: number;
};

export type LevelDetail = LevelRecord & {
  nodes: Array<{ node_id: string; enabled: boolean }>;
};

function rowToLevel(
  row: typeof levels.$inferSelect,
  counts: { enabled: number; total: number }
): LevelRecord {
  return {
    id: row.id,
    name: row.name,
    sort_order: row.sortOrder,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    enabled_count: counts.enabled,
    total_count: counts.total,
  };
}

function levelNodeCounts(levelId: string): { enabled: number; total: number } {
  const rows = getDb().select().from(levelNodes).where(eq(levelNodes.levelId, levelId)).all();
  return {
    total: rows.length,
    enabled: rows.filter((row) => row.enabled).length,
  };
}

export function listLevels(): LevelRecord[] {
  return getDb()
    .select()
    .from(levels)
    .orderBy(asc(levels.sortOrder), asc(levels.name))
    .all()
    .map((row) => rowToLevel(row, levelNodeCounts(row.id)));
}

export function getLevelById(levelId: string): LevelDetail | null {
  const row = getDb().select().from(levels).where(eq(levels.id, levelId)).get();
  if (!row) return null;
  const levelNodeRows = getDb()
    .select()
    .from(levelNodes)
    .where(eq(levelNodes.levelId, levelId))
    .all()
    .map((item) => ({ node_id: item.nodeId, enabled: Boolean(item.enabled) }));
  return {
    ...rowToLevel(row, {
      total: levelNodeRows.length,
      enabled: levelNodeRows.filter((n) => n.enabled).length,
    }),
    nodes: levelNodeRows,
  };
}

export function loadLevelEnabledMap(levelId: string | null | undefined): LevelNodeEnabledMap | null {
  if (!levelId) return null;
  const rows = getDb().select().from(levelNodes).where(eq(levelNodes.levelId, levelId)).all();
  const map: LevelNodeEnabledMap = new Map();
  for (const row of rows) map.set(row.nodeId, Boolean(row.enabled));
  // Nodes missing from the snapshot are treated as off for Grammar/Lexicon.
  const catalog = getDb().select({ nodeId: nodes.nodeId, category: nodes.category }).from(nodes).all();
  for (const item of catalog) {
    if (!isLevelConfigCategory(item.category)) continue;
    if (!map.has(item.nodeId)) map.set(item.nodeId, false);
  }
  return map;
}

function writeLevelNodes(
  levelId: string,
  nodeList: Array<{ node_id: string; enabled: boolean }>
): void {
  const db = getDb();
  db.delete(levelNodes).where(eq(levelNodes.levelId, levelId)).run();
  for (const node of nodeList) {
    db.insert(levelNodes)
      .values({
        levelId,
        nodeId: node.node_id,
        enabled: node.enabled,
      })
      .run();
  }
}

export function createLevel(params: {
  name: string;
  node_enabled: Array<{ node_id: string; enabled: boolean }>;
}): LevelDetail {
  const name = params.name.trim();
  if (name.length < 1 || name.length > 80) {
    throw new Error("Enter a level name (1–80 characters).");
  }
  if (!params.node_enabled.length) {
    throw new Error("A level needs at least one Grammar/Lexicon node.");
  }
  const now = new Date().toISOString();
  const id = `level_${crypto.randomUUID().slice(0, 12)}`;
  const existing = listLevels();
  const sortOrder = existing.length === 0 ? 0 : Math.max(...existing.map((l) => l.sort_order)) + 1;

  getDb()
    .insert(levels)
    .values({
      id,
      name,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  writeLevelNodes(id, params.node_enabled);
  const detail = getLevelById(id);
  if (!detail) throw new Error("Failed to create level.");
  return detail;
}

export function renameLevel(levelId: string, name: string): LevelDetail {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    throw new Error("Enter a level name (1–80 characters).");
  }
  const existing = getLevelById(levelId);
  if (!existing) throw new Error("Level not found.");
  const now = new Date().toISOString();
  getDb()
    .update(levels)
    .set({ name: trimmed, updatedAt: now })
    .where(eq(levels.id, levelId))
    .run();
  return getLevelById(levelId)!;
}

export function replaceLevelNodes(
  levelId: string,
  nodeList: Array<{ node_id: string; enabled: boolean }>
): LevelDetail {
  const existing = getLevelById(levelId);
  if (!existing) throw new Error("Level not found.");
  if (!nodeList.length) throw new Error("A level needs at least one Grammar/Lexicon node.");
  const now = new Date().toISOString();
  writeLevelNodes(levelId, nodeList);
  getDb().update(levels).set({ updatedAt: now }).where(eq(levels.id, levelId)).run();
  return getLevelById(levelId)!;
}

export function setLevelNodeEnabled(
  levelId: string,
  nodeId: string,
  enabled: boolean
): LevelDetail {
  const existing = getLevelById(levelId);
  if (!existing) throw new Error("Level not found.");
  const node = getDb().select().from(nodes).where(eq(nodes.nodeId, nodeId)).get();
  if (!node || !isLevelConfigCategory(node.category)) {
    throw new Error("That node is not part of Grammar/Lexicon levels.");
  }
  const now = new Date().toISOString();
  getDb()
    .insert(levelNodes)
    .values({ levelId, nodeId, enabled })
    .onConflictDoUpdate({
      target: [levelNodes.levelId, levelNodes.nodeId],
      set: { enabled },
    })
    .run();
  getDb().update(levels).set({ updatedAt: now }).where(eq(levels.id, levelId)).run();
  return getLevelById(levelId)!;
}

export function deleteLevel(levelId: string): boolean {
  const existing = getLevelById(levelId);
  if (!existing) return false;
  // Clear assignments so classmates fall back to customizable config.
  getDb().update(appUsers).set({ levelId: null }).where(eq(appUsers.levelId, levelId)).run();
  getDb().delete(levelNodes).where(eq(levelNodes.levelId, levelId)).run();
  getDb().delete(levels).where(eq(levels.id, levelId)).run();
  return true;
}

/** Overlay viewer nodes with an assigned Level's Grammar/Lexicon enables. */
export function applyLevelToNodes(
  nodesList: NodeRecord[],
  levelId: string | null | undefined
): NodeRecord[] {
  return applyLevelEnabledOverlay(nodesList, loadLevelEnabledMap(levelId));
}
