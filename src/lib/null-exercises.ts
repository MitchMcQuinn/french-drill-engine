import type { NodeRecord, RollResult } from "@/lib/types";
import { sharedDrillCatalogKey } from "@/lib/shared-catalog";

/** Node ids that must be enabled for a saved drill to match the learner's config. */
export function rollConfigNodeIds(roll: RollResult): string[] {
  return [
    roll.clause_form.node_id,
    roll.tense_mood.node_id,
    roll.syntactic_frame.node_id,
    roll.verb.node_id,
    roll.subject.node_id,
    roll.complement_noun?.node_id,
    roll.modifier_adverb?.node_id,
    roll.modifier_adjective?.node_id,
    roll.relative_or_demo_pronoun?.node_id,
  ].filter((id): id is string => Boolean(id));
}

export function rollMatchesEnabledNodes(
  roll: RollResult,
  nodes: NodeRecord[] | ReadonlySet<string>
): boolean {
  const enabled: ReadonlySet<string> =
    nodes instanceof Set
      ? nodes
      : new Set(
          (nodes as NodeRecord[])
            .filter((n) => n.config.enabled)
            .map((n) => n.node_id)
        );
  const ids = rollConfigNodeIds(roll);
  if (ids.length === 0) return false;
  return ids.every((id) => enabled.has(id));
}

export function nullExerciseKeyFromRoll(roll: RollResult): string {
  return sharedDrillCatalogKey(roll);
}
