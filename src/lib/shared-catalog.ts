import {
  getClauseCode,
  getFrameCode,
  getTenseCode,
} from "@/lib/engine/constraints";
import type { PromptRenderOutput, RollResult, VerbConjugationTable } from "@/lib/types";

export function sharedDrillCatalogKey(roll: RollResult): string {
  return [
    getClauseCode(roll.clause_form),
    getTenseCode(roll.tense_mood),
    getFrameCode(roll.syntactic_frame),
    roll.verb.node_id,
    roll.complement_noun?.node_id ?? "",
    roll.subject.node_id,
    roll.determiner_mode,
    roll.locked_preposition ?? "",
    roll.modifier_adverb?.node_id ?? "",
    roll.modifier_adjective?.node_id ?? "",
    roll.relative_or_demo_pronoun?.node_id ?? "",
  ].join("|");
}

export function overlayCatalogRoll(cached: RollResult, rollId: string): RollResult {
  return { ...cached, roll_id: rollId };
}

export type SharedDrillRecord = {
  catalogKey: string;
  roll: RollResult | null;
  prompt: PromptRenderOutput | null;
  conjugationTable: VerbConjugationTable | null;
  approved: boolean;
};
