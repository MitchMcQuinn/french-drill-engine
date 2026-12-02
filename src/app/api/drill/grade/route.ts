import { z } from "zod";
import {
  applyCreditAssignment,
  getAllNodes,
  getEngineConfig,
  recordDrillAttempt,
} from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_LINE_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { gradeDrillResponse } from "@/lib/llm/grader";
import {
  generateVerbReferenceTable,
  shouldAttachVerbReferenceTable,
} from "@/lib/llm/verb-reference-table";
import { PromptRenderOutputSchema, type RollResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const GradeRequestSchema = z.object({
  roll: z.record(z.string(), z.unknown()),
  prompt: PromptRenderOutputSchema,
  userLine1: z.string().max(API_MAX_LINE_CHARS),
  userLine2: z.string().max(API_MAX_LINE_CHARS),
});

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "drill-grade", API_RATE_LIMITS.drillGrade);
  if (caller instanceof Response) return caller;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = GradeRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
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
      viewerId: viewerDataKey(caller),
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

    const conjugationTable = shouldAttachVerbReferenceTable(grade, roll)
      ? await generateVerbReferenceTable(roll)
      : null;

    return jsonPrivate({
      attempt_id: attemptId,
      grade,
      conjugation_table: conjugationTable,
      weight_updates: weightUpdates,
      llm_provider: provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to grade response.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
