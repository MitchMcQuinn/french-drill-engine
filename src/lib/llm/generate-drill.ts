import {
  approveSharedDrill,
  consumeDailyUncachedGenerate,
  DailyGenerateLimitError,
  getAllNodes,
  getAllNodesForViewer,
  getApprovedSharedDrill,
  getEngineConfig,
  getEngineConfigForViewer,
  isNullExerciseKey,
  listAdaptiveRollRules,
  pickApprovedCatalogDrillForConfig,
  recordGateReroll,
  recordGenerationOutcome,
} from "@/db/repository";
import {
  CATALOG_APPROVED_BY_GATE,
  shouldApproveGeneratedDrillForCatalog,
} from "@/lib/catalog-approve";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { executeSixStageRoll, type DiceRollOptions } from "@/lib/engine/dice-roll";
import { nullExerciseKeyFromRoll } from "@/lib/null-exercises";
import { combinationBanLabel } from "@/lib/combination-bans";
import { applyPermanentBanFromGateDeny } from "@/lib/gate-permanent-ban";
import { listCombinationBans } from "@/lib/repo/combination-bans";
import { overlayCatalogRoll, sharedDrillCatalogKey } from "@/lib/shared-catalog";
import type { GeneratedDrillPayload, PromptRenderOutput, RollResult } from "@/lib/types";
import { renderDrillPrompt } from "./prompt-renderer";
import {
  judgeNaturalFrench,
  logNaturalFrenchGateAttempt,
  parseForceNaturalGateDenies,
  runNaturalFrenchGateLoop,
  type NaturalFrenchGateLoopResult,
} from "./natural-french-gate";

export type GenerateDrillOptions = DiceRollOptions & {
  forceNaturalGateDenies?: number;
  viewerId?: string;
  /** Assigned Level; Grammar/Lexicon enables come from the Level when set. */
  levelId?: string | null;
  skipDailyQuota?: boolean;
};

function rollOptionsFrom(options?: GenerateDrillOptions): DiceRollOptions | undefined {
  if (!options) return undefined;
  const {
    forceNaturalGateDenies: _omitForce,
    viewerId: _omitViewer,
    levelId: _omitLevel,
    skipDailyQuota: _omitQuota,
    ...rollOptions
  } = options;
  return rollOptions;
}

function nodesForGenerate(options?: GenerateDrillOptions) {
  if (!options?.viewerId) return getAllNodes();
  return getAllNodesForViewer(options.viewerId, undefined, { levelId: options.levelId ?? null });
}

/** Placeholder prompt so a denylisted key can be denied without calling the LLM. */
function nullCatalogPrompt(roll: RollResult): PromptRenderOutput {
  return {
    target_verb_display: roll.verb.lemma || "—",
    line1_prompt: `[null catalog] ${sharedDrillCatalogKey(roll)}`,
    line2_instruction: "Skipped — previously rejected roll key.",
    context_hint: "",
    expected_line1_canonical: "—",
    expected_line2_canonical: "—",
  };
}

export async function generateOneDrill(
  options?: GenerateDrillOptions
): Promise<GeneratedDrillPayload> {
  const allNodes = nodesForGenerate(options);
  const adaptiveRules = listAdaptiveRollRules({ activeOnly: true, limit: 100 });
  const combinationBans = listCombinationBans({ activeOnly: true, limit: 200 });
  const config = options?.viewerId
    ? getEngineConfigForViewer(options.viewerId)
    : getEngineConfig();
  const roll = executeSixStageRoll(allNodes, config, {
    ...rollOptionsFrom(options),
    adaptiveRules,
    combinationBans,
  });
  const cached = getApprovedSharedDrill(roll);
  if (cached?.roll && cached.prompt) {
    const aligned = alignDrillToClozePolarity(
      overlayCatalogRoll(cached.roll, roll.roll_id),
      cached.prompt,
      allNodes
    );
    return {
      roll: aligned.roll,
      prompt: aligned.prompt,
      llm_provider: "catalog",
    };
  }

  // Previously rejected roll key: invalidate immediately, no LLM review.
  if (isNullExerciseKey(nullExerciseKeyFromRoll(roll))) {
    return {
      roll,
      prompt: nullCatalogPrompt(roll),
      llm_provider: "null_catalog",
    };
  }

  if (
    options?.viewerId &&
    !options.skipDailyQuota &&
    !consumeDailyUncachedGenerate(options.viewerId)
  ) {
    throw new DailyGenerateLimitError();
  }
  const { data: prompt, provider } = await renderDrillPrompt(roll);
  const aligned = alignDrillToClozePolarity(roll, prompt, allNodes);
  return {
    roll: aligned.roll,
    prompt: aligned.prompt,
    llm_provider: provider,
  };
}

/**
 * Generate a drill, then LLM-approve or silently regenerate.
 * Denied payloads never leave this function except after the retry cap,
 * which prefers a saved catalog drill matching the learner's config.
 */
export async function generateApprovedDrill(
  options?: GenerateDrillOptions
): Promise<NaturalFrenchGateLoopResult<GeneratedDrillPayload>> {
  const forceDenies = parseForceNaturalGateDenies(options?.forceNaturalGateDenies);
  const allNodes = nodesForGenerate(options);

  const result = await runNaturalFrenchGateLoop({
    generate: () => generateOneDrill(options),
    judge: async (payload) => {
      if (payload.llm_provider === "null_catalog") {
        return { decision: "deny" as const, reason: "null_catalog" };
      }
      if (payload.llm_provider === "catalog") {
        return { decision: "approve" as const, reason: "shared_catalog" };
      }
      return judgeNaturalFrench(payload.prompt, payload.roll);
    },
    forceDenies,
    log: logNaturalFrenchGateAttempt,
    onDeniedAttempt: ({ entry, verdict, payload, willReroll, maxAttempts }) => {
      // Permanent pattern bans must land before the next generate() in this loop,
      // and the resulting ban is attached to the cataloged denial for the Rerolls UI.
      let ban:
        | {
            id: string;
            kind: string;
            label: string;
          }
        | null = null;
      if (willReroll && entry.reason !== "forced_deny" && entry.reason !== "null_catalog") {
        const created = applyPermanentBanFromGateDeny({
          recommendation: verdict.permanent_pattern_ban,
          roll: payload.roll,
          denyReason: entry.reason,
        });
        if (created) {
          ban = {
            id: created.id,
            kind: created.kind,
            label: combinationBanLabel(created),
          };
        }
      }

      try {
        recordGateReroll({
          attempt: entry.attempt,
          maxAttempts,
          reason: entry.reason,
          willReroll,
          roll: payload.roll,
          prompt: payload.prompt,
          llmProvider: payload.llm_provider,
          viewerId: options?.viewerId ?? "",
          ban,
        });
      } catch (err) {
        console.error("[natural-french-gate] failed to persist reroll catalog entry:", err);
      }
    },
  });

  let finalResult: NaturalFrenchGateLoopResult<GeneratedDrillPayload>;
  if (result.outcome === "retry_cap") {
    const fallback = pickApprovedCatalogDrillForConfig(allNodes);
    if (fallback) {
      const aligned = alignDrillToClozePolarity(fallback.roll, fallback.prompt, allNodes);
      finalResult = {
        ...result,
        outcome: "catalog_fallback",
        payload: {
          roll: aligned.roll,
          prompt: aligned.prompt,
          llm_provider: "catalog",
        },
      };
    } else {
      finalResult = result;
    }
  } else {
    finalResult = result;
  }

  // Gate-approved drills enter the shared catalog immediately (no need to wait
  // for a learner to grade them correct), unless an active ban still matches.
  try {
    const bans = listCombinationBans({ activeOnly: true, limit: 200 });
    if (shouldApproveGeneratedDrillForCatalog(finalResult, bans)) {
      approveSharedDrill({
        roll: finalResult.payload.roll,
        prompt: finalResult.payload.prompt,
        approvedBy: CATALOG_APPROVED_BY_GATE,
      });
    }
  } catch (err) {
    console.error("[shared-catalog] failed to approve gate-passed drill:", err);
  }

  try {
    recordGenerationOutcome({
      outcome: finalResult.outcome,
      attempts: finalResult.attempts,
      llmProvider: finalResult.payload.llm_provider,
      verb: finalResult.payload.roll.verb.lemma ?? "",
      viewerId: options?.viewerId ?? "",
    });
  } catch (err) {
    console.error("[natural-french-gate] failed to persist generation outcome:", err);
  }

  return finalResult;
}
