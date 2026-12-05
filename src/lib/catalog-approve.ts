import {
  isClauseTenseBanned,
  isClauseVerbBanned,
  isVerbNounFrameBanned,
} from "@/lib/combination-bans";
import {
  getClauseCode,
  getFrameCode,
  getTenseCode,
} from "@/lib/engine/constraints";
import type { CombinationBanRecord, GeneratedDrillPayload, RollResult } from "@/lib/types";
import type { NaturalFrenchGateLoopResult } from "@/lib/llm/natural-french-gate";

export const CATALOG_APPROVED_BY_GATE = "natural_french_gate" as const;

/** True when an active grammar×lexicon ban would forbid this roll. */
export function rollHitsActiveCombinationBan(
  roll: RollResult,
  bans: CombinationBanRecord[] | undefined
): boolean {
  if (!bans?.length) return false;
  const clauseCode = getClauseCode(roll.clause_form);
  const tenseCode = getTenseCode(roll.tense_mood);
  const frameCode = getFrameCode(roll.syntactic_frame);
  const verbId = roll.verb.node_id;
  const nounId = roll.complement_noun?.node_id ?? "";

  if (isClauseTenseBanned(clauseCode, tenseCode, bans)) return true;
  if (isClauseVerbBanned(clauseCode, verbId, bans)) return true;
  if (
    nounId &&
    isVerbNounFrameBanned(frameCode, verbId, nounId, bans)
  ) {
    return true;
  }
  return false;
}

/**
 * Gate-approved, newly rendered drills can enter the shared catalog without a
 * learner first grading them correct — as long as no active ban matches.
 */
export function shouldApproveGeneratedDrillForCatalog(
  result: Pick<NaturalFrenchGateLoopResult<GeneratedDrillPayload>, "outcome" | "payload">,
  bans?: CombinationBanRecord[]
): boolean {
  if (result.outcome !== "approve") return false;
  const provider = result.payload.llm_provider;
  // Already cataloged, or a denylist stub — never write those.
  if (provider === "catalog" || provider === "null_catalog") return false;
  if (rollHitsActiveCombinationBan(result.payload.roll, bans)) return false;
  return true;
}
