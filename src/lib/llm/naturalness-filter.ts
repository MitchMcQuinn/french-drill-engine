import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import type { PromptRenderOutput, RollResult } from "@/lib/types";
import { PromptRenderOutputSchema } from "@/lib/types";
import { ensureCoordinatedClauses } from "@/lib/engine/clause-coordination";
import { getFrameCode, getNounMeta, isDirectObjectFrame, isLocativeIntransitiveFrame } from "@/lib/engine/constraints";
import {
  allowsPartitiveDirectObject,
  evaluatePromptNaturalness,
  finalizeNaturalPrompt,
} from "@/lib/engine/naturalness";
import { generateStructuredJson, isGeminiConfigured } from "./client";
import { ensureAdverbPositionLocked } from "./adverb-position";
import { ensureClozeVerbBlanksConsistent } from "./cloze-verb-blanks";
import { ensureRequiredComplementVisible } from "./visible-complement";
import { ensureIndefiniteCodCue } from "./indefinite-cod-cue";
import { ensureLine2InstructionMatchesGrade } from "./line2-instruction";
import { ensureImperativePersonVisible } from "./visible-imperative-person";
import { ensureSubjectGenderVisible } from "./visible-subject-gender";

const NaturalnessRewriteSchema = z.object({
  natural: z.boolean(),
  issues: z.array(z.string()).default([]),
  line1_prompt: z.string().min(1),
  expected_line1_canonical: z.string().min(1),
  expected_line2_canonical: z.string().min(1),
  line2_instruction: z.string().min(1),
});

const NATURALNESS_REWRITE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    natural: { type: Type.BOOLEAN },
    issues: { type: Type.ARRAY, items: { type: Type.STRING } },
    line1_prompt: { type: Type.STRING },
    expected_line1_canonical: { type: Type.STRING },
    expected_line2_canonical: { type: Type.STRING },
    line2_instruction: { type: Type.STRING },
  },
  required: [
    "natural",
    "line1_prompt",
    "expected_line1_canonical",
    "expected_line2_canonical",
    "line2_instruction",
  ],
};

const SYSTEM_INSTRUCTION = `You repair French drill sentences so they sound like real French while obeying a rolled grammar spec.

Hard rules:
- Keep the rolled complement_phrase VERBATIM as the direct object NP. Never rewrite "un dictionnaire" / "le dictionnaire" as partitive "du dictionnaire".
- Countable direct objects take un/une or le/la/l'/les, never partitive du/de la/de l'. "descendre du dictionnaire" is unnatural (it reads as "come down from the dictionary"). Attested: "descendre un dictionnaire" / "descendre le dictionnaire".
- After ne … pas, indefinite/partitive objects use de/d' ("de cartons", "de fromage", "d'architecture"). Never keep des/du/de la under pas. Do not rewrite locative PPs such as "de l'escalier".
- Line 2 clitics MUST match target_clitics (le/la/l'/les for definite objects; en for un/une/du/des). Do not force "en" onto a definite object.
- You MAY keep a locative PP (de la bibliothèque, dans la cave) AFTER the object NP. Never invent "dans les marches". Prefer "à l'hôtel" over "dans l'hôtel". Countable CODs that are not mass/food stay definite ("les poubelles"), not partitive des.
- Do not invent a new object noun. Do not blank the object.
- Keep any subject gender tag on line1_prompt (e.g. "Vous [F/pl]"). Never copy it into the canonical sentences.
- Keep any imperative person cue on line1_prompt (e.g. "(nous) ______ … !"). Never copy (tu)/(nous)/(vous) into the canonical sentences.

Return the repaired cloze + canonicals. If the input is already natural, copy it unchanged and set natural=true.`;

function collocationHint(roll: RollResult): string {
  const noun = roll.complement_noun;
  const frameCode = getFrameCode(roll.syntactic_frame);
  if (!noun) return "";
  const meta = getNounMeta(noun);
  const partitiveOk = allowsPartitiveDirectObject(roll.verb, noun, frameCode);
  if (isDirectObjectFrame(frameCode)) {
    if (!partitiveOk && meta.number === "sg") {
      return `The object "${noun.lemma}" is countable. Use "${roll.complement_phrase}", never "du/de la ${noun.lemma}" as a COD.`;
    }
    if (!partitiveOk && meta.number === "pl") {
      return `The object "${noun.lemma}" is a countable plural, not a mass/food partitive. Use definite "${roll.complement_phrase}" (les poubelles), never des.`;
    }
  }
  if (isLocativeIntransitiveFrame(frameCode)) {
    return `Keep locative complement_phrase "${roll.complement_phrase}" verbatim. Prefer à l'hôtel, de l'escalier; never dans les marches.`;
  }
  return `Keep complement_phrase "${roll.complement_phrase}" verbatim.`;
}

export function applyMechanicalNaturalness(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  return ensureCoordinatedClauses(
    ensureAdverbPositionLocked(
      ensureImperativePersonVisible(
        ensureClozeVerbBlanksConsistent(
          finalizeNaturalPrompt(
            ensureIndefiniteCodCue(
              ensureLine2InstructionMatchesGrade(
                ensureSubjectGenderVisible(ensureRequiredComplementVisible(prompt, roll), roll),
                roll
              ),
              roll
            ),
            roll
          ),
          roll
        ),
        roll
      ),
      roll
    ),
    roll
  );
}

/**
 * Mechanical collocation repair, then an optional Gemini rewrite if issues remain.
 * Never requires an API key; Gemini is a second pass only.
 */
export async function applyNaturalnessCheck(
  prompt: PromptRenderOutput,
  roll: RollResult
): Promise<PromptRenderOutput> {
  const mechanical = applyMechanicalNaturalness(prompt, roll);
  const remaining = evaluatePromptNaturalness(mechanical, roll);
  if (remaining.length === 0 || !isGeminiConfigured()) {
    return mechanical;
  }

  try {
    const rewritten = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: `Repair this drill if the French is unnatural.\n${collocationHint(roll)}\n\nRoll constraints:\n${JSON.stringify(
        {
          verb: roll.verb.lemma,
          frame: roll.syntactic_frame.lemma,
          complement_phrase: roll.complement_phrase,
          determiner_mode: roll.determiner_mode,
          target_clitics: roll.target_clitics,
        },
        null,
        2
      )}\n\nCurrent prompt:\n${JSON.stringify(mechanical, null, 2)}`,
      responseSchema: NATURALNESS_REWRITE_SCHEMA,
      zodSchema: NaturalnessRewriteSchema,
      temperature: 0.1,
    });

    const merged = PromptRenderOutputSchema.parse({
      ...mechanical,
      line1_prompt: rewritten.line1_prompt,
      expected_line1_canonical: rewritten.expected_line1_canonical,
      expected_line2_canonical: rewritten.expected_line2_canonical,
      line2_instruction: rewritten.line2_instruction,
    });
    return applyMechanicalNaturalness(merged, roll);
  } catch (err) {
    console.error("[applyNaturalnessCheck] Gemini repair failed, keeping mechanical result:", err);
    return mechanical;
  }
}
