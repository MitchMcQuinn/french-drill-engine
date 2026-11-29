import { getAllNodes, getEngineConfig } from "@/db/repository";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { executeSixStageRoll, type DiceRollOptions } from "@/lib/engine/dice-roll";
import type { GeneratedDrillPayload } from "@/lib/types";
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
};

function rollOptionsFrom(options?: GenerateDrillOptions): DiceRollOptions | undefined {
  if (!options) return undefined;
  const { forceNaturalGateDenies: _omit, ...rollOptions } = options;
  return rollOptions;
}

export async function generateOneDrill(
  options?: GenerateDrillOptions
): Promise<GeneratedDrillPayload> {
  const allNodes = getAllNodes();
  const config = getEngineConfig();
  const roll = executeSixStageRoll(allNodes, config, rollOptionsFrom(options));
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
 */
export async function generateApprovedDrill(
  options?: GenerateDrillOptions
): Promise<NaturalFrenchGateLoopResult<GeneratedDrillPayload>> {
  const forceDenies = parseForceNaturalGateDenies(options?.forceNaturalGateDenies);
  return runNaturalFrenchGateLoop({
    generate: () => generateOneDrill(options),
    judge: (payload) => judgeNaturalFrench(payload.prompt, payload.roll),
    forceDenies,
    log: logNaturalFrenchGateAttempt,
  });
}
