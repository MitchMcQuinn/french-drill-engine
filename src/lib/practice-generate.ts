import type { GeneratedDrillPayload } from "@/lib/types";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { finalizeNaturalPrompt } from "@/lib/engine/naturalness";
import { ensureAdverbPositionLocked } from "@/lib/llm/adverb-position";
import { ensureClozeVerbBlanksConsistent } from "@/lib/llm/cloze-verb-blanks";
import { ensureIndefiniteCodCue } from "@/lib/llm/indefinite-cod-cue";
import { ensureLine2InstructionMatchesGrade } from "@/lib/llm/line2-instruction";
import { ensureImperativePersonVisible } from "@/lib/llm/visible-imperative-person";
import { ensureRequiredComplementVisible } from "@/lib/llm/visible-complement";
import {
  ensureSubjectGenderVisible,
} from "@/lib/llm/visible-subject-gender";
import { replayAttemptIdFromSearch } from "@/lib/practice-ux";

export const GENERATE_FORCE_PARAM_KEYS = [
  "forceClauseNodeId",
  "forceTenseNodeId",
  "forceFrameNodeId",
  "forceVerbNodeId",
  "forceNounNodeId",
  "forceSubjectNodeId",
  "forceAdverbNodeId",
  "forceDeterminerMode",
  "forceNaturalGateDenies",
] as const;

export type GenerateForceBody = Partial<Record<(typeof GENERATE_FORCE_PARAM_KEYS)[number], string>>;

/** Stable key so a prefetch is only consumed when force/replay context still matches. */
export function practiceGenerateCacheKey(
  forceBody: GenerateForceBody,
  replayId: string | null
): string {
  if (replayId) return `replay:${replayId}`;
  const entries = GENERATE_FORCE_PARAM_KEYS.map((k) => [k, forceBody[k] ?? ""] as const);
  return `gen:${JSON.stringify(entries)}`;
}

export function readGenerateForceBodyFromSearch(search: string): GenerateForceBody {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const forceBody: GenerateForceBody = {};
  for (const key of GENERATE_FORCE_PARAM_KEYS) {
    const value = q.get(key);
    if (value) forceBody[key] = value;
  }
  return forceBody;
}

export function readPracticeGenerateContext(search: string): {
  forceBody: GenerateForceBody;
  replayId: string | null;
  cacheKey: string;
} {
  const forceBody = readGenerateForceBodyFromSearch(search);
  const replayId = replayAttemptIdFromSearch(search);
  return {
    forceBody,
    replayId,
    cacheKey: practiceGenerateCacheKey(forceBody, replayId),
  };
}

/** Client-side prompt repairs that used to live inline in DrillWorkspace. */
export function preparePracticeDrill(
  payload: GeneratedDrillPayload
): GeneratedDrillPayload {
  const repairedPrompt = ensureAdverbPositionLocked(
    ensureImperativePersonVisible(
      ensureClozeVerbBlanksConsistent(
        finalizeNaturalPrompt(
          ensureIndefiniteCodCue(
            ensureLine2InstructionMatchesGrade(
              ensureSubjectGenderVisible(
                ensureRequiredComplementVisible(payload.prompt, payload.roll),
                payload.roll
              ),
              payload.roll
            ),
            payload.roll
          ),
          payload.roll
        ),
        payload.roll
      ),
      payload.roll
    ),
    payload.roll
  );
  const aligned = alignDrillToClozePolarity(payload.roll, repairedPrompt);
  return {
    ...payload,
    roll: aligned.roll,
    prompt: aligned.prompt,
  };
}

export async function requestPracticeDrill(params: {
  forceBody: GenerateForceBody;
  replayId: string | null;
  fetchImpl?: typeof fetch;
}): Promise<GeneratedDrillPayload> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = params.replayId
    ? await fetchFn(`/api/drill/replay?attemptId=${encodeURIComponent(params.replayId)}`)
    : await fetchFn("/api/drill/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params.forceBody),
      });
  const data = (await res.json()) as GeneratedDrillPayload & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Failed to generate exercise.");
  }
  return preparePracticeDrill(data);
}

/** Prefetch is only useful for live generates — not one-off replay links. */
export function shouldPrefetchNextPracticeDrill(replayId: string | null): boolean {
  return !replayId;
}
