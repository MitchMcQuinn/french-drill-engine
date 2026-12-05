import { getClauseCode, getFrameCode, getTenseCode } from "@/lib/engine/constraints";
import {
  createCombinationBan,
  listCombinationBans,
  type CreateCombinationBanInput,
} from "@/lib/repo/combination-bans";
import type {
  CombinationBanKind,
  CombinationBanRecord,
  RollResult,
} from "@/lib/types";
import type { PermanentPatternBanRecommendation } from "@/lib/llm/natural-french-gate";

export const GATE_PERMANENT_BAN_CREATED_BY = "natural_french_gate";

function alreadyExists(
  kind: CombinationBanKind,
  fields: {
    clause_code?: string | null;
    tense_code?: string | null;
    frame_code?: string | null;
    verb_node_id?: string | null;
    noun_node_id?: string | null;
  }
): boolean {
  return listCombinationBans({ activeOnly: true, kind, limit: 300 }).some((ban) => {
    if (kind === "clause_tense") {
      return (
        ban.clause_code === fields.clause_code && ban.tense_code === fields.tense_code
      );
    }
    if (kind === "clause_verb") {
      return (
        ban.clause_code === fields.clause_code &&
        ban.verb_node_id === fields.verb_node_id
      );
    }
    return (
      ban.verb_node_id === fields.verb_node_id &&
      ban.noun_node_id === fields.noun_node_id &&
      (!ban.frame_code || ban.frame_code === fields.frame_code)
    );
  });
}

/**
 * Build a permanent combination ban from a denied roll + gate recommendation.
 * Returns null when the recommendation should not apply, fields are missing,
 * or an equivalent active ban already exists.
 */
export function buildPermanentBanInputFromGateDeny(params: {
  recommendation: PermanentPatternBanRecommendation | null | undefined;
  roll: RollResult;
  denyReason: string;
}): CreateCombinationBanInput | null {
  const rec = params.recommendation;
  if (!rec?.apply) return null;

  const clauseCode = getClauseCode(params.roll.clause_form);
  const tenseCode = getTenseCode(params.roll.tense_mood);
  const frameCode = getFrameCode(params.roll.syntactic_frame);
  const verb = params.roll.verb;
  const noun = params.roll.complement_noun;
  const notes = [rec.rationale.trim(), params.denyReason.trim()]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 500);

  if (rec.kind === "clause_tense") {
    if (alreadyExists("clause_tense", { clause_code: clauseCode, tense_code: tenseCode })) {
      return null;
    }
    return {
      kind: "clause_tense",
      clause_code: clauseCode,
      tense_code: tenseCode,
      notes,
      created_by: GATE_PERMANENT_BAN_CREATED_BY,
    };
  }

  if (rec.kind === "clause_verb") {
    if (
      alreadyExists("clause_verb", {
        clause_code: clauseCode,
        verb_node_id: verb.node_id,
      })
    ) {
      return null;
    }
    return {
      kind: "clause_verb",
      clause_code: clauseCode,
      verb_node_id: verb.node_id,
      verb: verb.lemma ?? "",
      notes,
      created_by: GATE_PERMANENT_BAN_CREATED_BY,
    };
  }

  if (rec.kind === "verb_noun_frame") {
    if (!noun) return null;
    if (
      alreadyExists("verb_noun_frame", {
        verb_node_id: verb.node_id,
        noun_node_id: noun.node_id,
        frame_code: frameCode,
      })
    ) {
      return null;
    }
    return {
      kind: "verb_noun_frame",
      verb_node_id: verb.node_id,
      verb: verb.lemma ?? "",
      noun_node_id: noun.node_id,
      noun: noun.lemma ?? "",
      frame_code: frameCode,
      notes,
      created_by: GATE_PERMANENT_BAN_CREATED_BY,
    };
  }

  return null;
}

/**
 * Persist a permanent pattern ban recommended by the Natural French gate
 * so the next generate in the same deny loop cannot roll the same pattern.
 */
export function applyPermanentBanFromGateDeny(params: {
  recommendation: PermanentPatternBanRecommendation | null | undefined;
  roll: RollResult;
  denyReason: string;
}): CombinationBanRecord | null {
  const input = buildPermanentBanInputFromGateDeny(params);
  if (!input) return null;
  try {
    const created = createCombinationBan(input);
    console.info("[natural-french-gate] permanent pattern ban applied", {
      kind: created.kind,
      clause_code: created.clause_code,
      tense_code: created.tense_code,
      frame_code: created.frame_code,
      verb: created.verb,
      noun: created.noun,
      notes: created.notes,
    });
    return created;
  } catch (err) {
    console.error("[natural-french-gate] failed to apply permanent pattern ban:", err);
    return null;
  }
}
