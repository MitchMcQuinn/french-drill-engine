import {
  consumeDailyUncachedGenerate,
  DailyGenerateLimitError,
  getAllNodes,
  getAllNodesForViewer,
  getApprovedSharedDrill,
  getEngineConfig,
  getEngineConfigForViewer,
} from "@/db/repository";
import {
  ensureCoordinatedClauses,
  judgeCoordinatedClauseShape,
  promptMatchesRolledClauseForm,
} from "@/lib/engine/clause-coordination";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { executeSixStageRoll, type DiceRollOptions } from "@/lib/engine/dice-roll";
import { overlayCatalogRoll } from "@/lib/shared-catalog";
import type { GeneratedDrillPayload, RollResult } from "@/lib/types";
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
  skipDailyQuota?: boolean;
  /** Fired after each sampled roll, before slow prompt rendering. */
  onRollSampled?: (roll: RollResult) => void;
};

function rollOptionsFrom(options?: GenerateDrillOptions): DiceRollOptions | undefined {
  if (!options) return undefined;
  const {
    forceNaturalGateDenies: _omitForce,
    viewerId: _omitViewer,
    skipDailyQuota: _omitQuota,
    onRollSampled: _omitProgress,
    ...rollOptions
  } = options;
  return rollOptions;
}

export async function generateOneDrill(
  options?: GenerateDrillOptions
): Promise<GeneratedDrillPayload> {
  const allNodes = options?.viewerId
    ? getAllNodesForViewer(options.viewerId)
    : getAllNodes();
  const config = options?.viewerId
    ? getEngineConfigForViewer(options.viewerId)
    : getEngineConfig();
  const roll = executeSixStageRoll(allNodes, config, rollOptionsFrom(options));
  const cached = getApprovedSharedDrill(roll);
  if (cached?.roll && cached.prompt) {
    const aligned = alignDrillToClozePolarity(
      overlayCatalogRoll(cached.roll, roll.roll_id),
      cached.prompt,
      allNodes
    );
    if (promptMatchesRolledClauseForm(aligned.prompt, aligned.roll)) {
      const payload = {
        roll: aligned.roll,
        prompt: aligned.prompt,
        llm_provider: "catalog" as const,
      };
      options?.onRollSampled?.(payload.roll);
      return payload;
    }
  }
  // Emit the real roll before the slow LLM so the wait UI can stay honest.
  options?.onRollSampled?.(roll);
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
 * Denied payloads never leave this function except after the retry cap.
 * Catalog hits skip Gemini and the quality gate.
 */
function ensureGeneratedDrillMatchesClauseForm(
  payload: GeneratedDrillPayload
): GeneratedDrillPayload {
  const prompt = ensureCoordinatedClauses(payload.prompt, payload.roll);
  if (prompt === payload.prompt) return payload;
  return { ...payload, prompt };
}

export async function generateApprovedDrill(
  options?: GenerateDrillOptions
): Promise<NaturalFrenchGateLoopResult<GeneratedDrillPayload>> {
  const forceDenies = parseForceNaturalGateDenies(options?.forceNaturalGateDenies);
  const result = await runNaturalFrenchGateLoop({
    generate: () => generateOneDrill(options),
    judge: async (payload) => {
      const structural = judgeCoordinatedClauseShape(payload.prompt, payload.roll);
      if (structural) return structural;
      if (payload.llm_provider === "catalog") {
        return { decision: "approve" as const, reason: "shared_catalog" };
      }
      return judgeNaturalFrench(payload.prompt, payload.roll);
    },
    forceDenies,
    log: logNaturalFrenchGateAttempt,
  });
  return {
    ...result,
    payload: ensureGeneratedDrillMatchesClauseForm(result.payload),
  };
}
