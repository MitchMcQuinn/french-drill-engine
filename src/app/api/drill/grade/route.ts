import { NextResponse } from "next/server";
import { z } from "zod";
import {
  applyCreditAssignment,
  getAllNodes,
  getEngineConfig,
  recordDrillAttempt,
} from "@/db/repository";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { PromptRenderOutputSchema, type RollResult } from "@/lib/types";

const GradeRequestSchema = z.object({
  roll: z.record(z.string(), z.unknown()),
  prompt: PromptRenderOutputSchema,
  userLine1: z.string(),
  userLine2: z.string(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = GradeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid grading payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const incomingRoll = parsed.data.roll as unknown as RollResult;
    const { userLine1, userLine2 } = parsed.data;
    const aligned = alignDrillToClozePolarity(
      incomingRoll,
      parsed.data.prompt,
      getAllNodes()
    );
    const { roll, prompt } = aligned;
    const config = getEngineConfig();

    const { data: grade, provider } = await gradeDrillResponse({
      roll,
      prompt,
      userLine1,
      userLine2,
    });

    const attemptId = recordDrillAttempt({
      roll,
      prompt,
      userLine1,
      userLine2,
      grade,
    });

    const weightUpdates = applyCreditAssignment({
      errorNodes: grade.error_nodes,
      masteredNodes: grade.mastered_nodes,
      decayAlpha: config.decay_alpha,
    });

    return NextResponse.json({
      attempt_id: attemptId,
      grade,
      weight_updates: weightUpdates,
      llm_provider: provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to grade response.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
