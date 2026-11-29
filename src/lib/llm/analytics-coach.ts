import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import type { CoachSummary } from "@/lib/analytics-insights";
import { generateStructuredJson, isGeminiConfigured } from "./client";

const CoachSchema = z.object({
  headline: z.string().min(1).max(80),
  body: z.string().min(1).max(420),
  focus: z.string().nullable(),
});

const COACH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    headline: { type: Type.STRING },
    body: { type: Type.STRING },
    focus: { type: Type.STRING, nullable: true },
  },
  required: ["headline", "body", "focus"],
};

const SYSTEM_INSTRUCTION = `You write a brief coach snapshot for a French syntax drill dashboard.
Rewrite the provided heuristic snapshot in a warm, precise tutor voice.
Rules:
- 1 short headline (max 8 words) and 2 sentences of body.
- Do not invent counts, percentages, mechanic names, or trends that are not in the heuristic snapshot.
- You may rephrase, but every number in your body must already appear in the heuristic body or stats JSON.
- focus must be one of the allowed_focus values, or null.
- No markdown. No bullet lists.`;

export async function polishCoachSummary(params: {
  draft: CoachSummary;
  allowedFocus: string[];
  statsJson: string;
}): Promise<CoachSummary> {
  if (!isGeminiConfigured()) return params.draft;

  const allowed = new Set(params.allowedFocus.filter(Boolean));
  try {
    const polished = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: JSON.stringify(
        {
          heuristic: params.draft,
          stats: JSON.parse(params.statsJson) as unknown,
          allowed_focus: params.allowedFocus,
        },
        null,
        2
      ),
      responseSchema: COACH_RESPONSE_SCHEMA,
      zodSchema: CoachSchema,
      temperature: 0.2,
    });

    const focus =
      polished.focus && allowed.has(polished.focus) ? polished.focus : params.draft.focus;
    return {
      headline: polished.headline.trim(),
      body: polished.body.trim(),
      focus,
    };
  } catch {
    return params.draft;
  }
}
