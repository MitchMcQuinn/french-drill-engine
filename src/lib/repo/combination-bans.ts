import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import { getDb } from "@/db";
import { combinationBans } from "@/db/schema";
import type { CombinationBanKind, CombinationBanRecord } from "@/lib/types";

type BanRow = typeof combinationBans.$inferSelect;

function mapRow(row: BanRow): CombinationBanRecord {
  return {
    id: row.id,
    kind: row.kind as CombinationBanKind,
    clause_code: row.clauseCode,
    tense_code: row.tenseCode,
    frame_code: row.frameCode,
    verb_node_id: row.verbNodeId,
    verb: row.verb,
    noun_node_id: row.nounNodeId,
    noun: row.noun,
    notes: row.notes,
    active: row.active,
    created_by: row.createdBy,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

export type ListCombinationBansOptions = {
  activeOnly?: boolean;
  kind?: CombinationBanKind;
  limit?: number;
};

export function listCombinationBans(
  options: ListCombinationBansOptions = {}
): CombinationBanRecord[] {
  const db = getDb();
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500);
  const conditions = [];
  if (options.activeOnly) conditions.push(eq(combinationBans.active, true));
  if (options.kind) conditions.push(eq(combinationBans.kind, options.kind));

  const rows =
    conditions.length > 0
      ? db
          .select()
          .from(combinationBans)
          .where(and(...conditions))
          .orderBy(desc(combinationBans.updatedAt))
          .limit(limit)
          .all()
      : db
          .select()
          .from(combinationBans)
          .orderBy(desc(combinationBans.updatedAt))
          .limit(limit)
          .all();

  return rows.map(mapRow);
}

/** Full combination_bans dump for super-admin config export (no UI list cap). */
export function listCombinationBansForExport(): CombinationBanRecord[] {
  return getDb()
    .select()
    .from(combinationBans)
    .orderBy(desc(combinationBans.updatedAt))
    .all()
    .map(mapRow);
}

export type CreateCombinationBanInput = {
  kind: CombinationBanKind;
  clause_code?: string | null;
  tense_code?: string | null;
  frame_code?: string | null;
  verb_node_id?: string | null;
  verb?: string;
  noun_node_id?: string | null;
  noun?: string;
  notes?: string;
  active?: boolean;
  created_by: string;
};

function validateCreate(input: CreateCombinationBanInput): string | null {
  if (input.kind === "clause_tense") {
    if (!input.clause_code?.trim() || !input.tense_code?.trim()) {
      return "clause_tense bans require clause_code and tense_code";
    }
  } else if (input.kind === "clause_verb") {
    if (!input.clause_code?.trim() || !input.verb_node_id?.trim()) {
      return "clause_verb bans require clause_code and verb_node_id";
    }
  } else if (input.kind === "verb_noun_frame") {
    if (!input.verb_node_id?.trim() || !input.noun_node_id?.trim()) {
      return "verb_noun_frame bans require verb_node_id and noun_node_id";
    }
  } else {
    return "kind must be clause_tense, clause_verb, or verb_noun_frame";
  }
  return null;
}

export function createCombinationBan(
  input: CreateCombinationBanInput
): CombinationBanRecord {
  const error = validateCreate(input);
  if (error) throw new Error(error);

  const now = new Date().toISOString();
  const id = randomUUID();
  const db = getDb();
  const kind = input.kind;

  db.insert(combinationBans)
    .values({
      id,
      kind,
      clauseCode:
        kind === "clause_tense" || kind === "clause_verb"
          ? input.clause_code!.trim()
          : null,
      tenseCode: kind === "clause_tense" ? input.tense_code!.trim() : null,
      frameCode:
        kind === "verb_noun_frame" ? input.frame_code?.trim() || null : null,
      verbNodeId:
        kind === "clause_verb" || kind === "verb_noun_frame"
          ? input.verb_node_id!.trim()
          : null,
      verb:
        kind === "clause_verb" || kind === "verb_noun_frame"
          ? (input.verb ?? "").trim()
          : "",
      nounNodeId:
        kind === "verb_noun_frame" ? input.noun_node_id!.trim() : null,
      noun: kind === "verb_noun_frame" ? (input.noun ?? "").trim() : "",
      notes: (input.notes ?? "").trim(),
      active: input.active ?? true,
      createdBy: input.created_by,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const row = db
    .select()
    .from(combinationBans)
    .where(eq(combinationBans.id, id))
    .get();
  if (!row) throw new Error("Failed to create combination ban");
  return mapRow(row);
}

export type UpdateCombinationBanInput = {
  notes?: string;
  active?: boolean;
  clause_code?: string | null;
  tense_code?: string | null;
  frame_code?: string | null;
  verb_node_id?: string | null;
  verb?: string;
  noun_node_id?: string | null;
  noun?: string;
};

export function updateCombinationBan(
  id: string,
  patch: UpdateCombinationBanInput
): CombinationBanRecord | null {
  const db = getDb();
  const existing = db
    .select()
    .from(combinationBans)
    .where(eq(combinationBans.id, id))
    .get();
  if (!existing) return null;

  const kind = existing.kind as CombinationBanKind;
  const updates: Partial<BanRow> = {
    updatedAt: new Date().toISOString(),
  };

  if (patch.notes !== undefined) updates.notes = patch.notes.trim();
  if (patch.active !== undefined) updates.active = patch.active;

  if (kind === "clause_tense") {
    if (patch.clause_code !== undefined) {
      updates.clauseCode = patch.clause_code?.trim() || null;
    }
    if (patch.tense_code !== undefined) {
      updates.tenseCode = patch.tense_code?.trim() || null;
    }
  } else if (kind === "clause_verb") {
    if (patch.clause_code !== undefined) {
      updates.clauseCode = patch.clause_code?.trim() || null;
    }
    if (patch.verb_node_id !== undefined) {
      updates.verbNodeId = patch.verb_node_id?.trim() || null;
    }
    if (patch.verb !== undefined) updates.verb = patch.verb.trim();
  } else {
    if (patch.frame_code !== undefined) {
      updates.frameCode = patch.frame_code?.trim() || null;
    }
    if (patch.verb_node_id !== undefined) {
      updates.verbNodeId = patch.verb_node_id?.trim() || null;
    }
    if (patch.verb !== undefined) updates.verb = patch.verb.trim();
    if (patch.noun_node_id !== undefined) {
      updates.nounNodeId = patch.noun_node_id?.trim() || null;
    }
    if (patch.noun !== undefined) updates.noun = patch.noun.trim();
  }

  const nextClause = updates.clauseCode ?? existing.clauseCode;
  const nextTense = updates.tenseCode ?? existing.tenseCode;
  const nextVerb = updates.verbNodeId ?? existing.verbNodeId;
  const nextNoun = updates.nounNodeId ?? existing.nounNodeId;
  if (kind === "clause_tense" && (!nextClause || !nextTense)) {
    throw new Error("clause_tense bans require clause_code and tense_code");
  }
  if (kind === "clause_verb" && (!nextClause || !nextVerb)) {
    throw new Error("clause_verb bans require clause_code and verb_node_id");
  }
  if (kind === "verb_noun_frame" && (!nextVerb || !nextNoun)) {
    throw new Error("verb_noun_frame bans require verb_node_id and noun_node_id");
  }

  db.update(combinationBans)
    .set(updates)
    .where(eq(combinationBans.id, id))
    .run();

  const row = db
    .select()
    .from(combinationBans)
    .where(eq(combinationBans.id, id))
    .get();
  return row ? mapRow(row) : null;
}

export function deleteCombinationBan(id: string): boolean {
  const db = getDb();
  const result = db
    .delete(combinationBans)
    .where(eq(combinationBans.id, id))
    .run();
  return (result.changes ?? 0) > 0;
}

export function getCombinationBan(id: string): CombinationBanRecord | null {
  const row = getDb()
    .select()
    .from(combinationBans)
    .where(eq(combinationBans.id, id))
    .get();
  return row ? mapRow(row) : null;
}
