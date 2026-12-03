import { z } from "zod";
import {
  applyCreditAssignment,
  approveSharedDrill,
  consumeDailyGrade,
  getAllNodesForViewer,
  getEngineConfigForViewer,
  getSharedDrill,
  recordDrillAttempt,
  saveSharedDrillConjugationTable,
} from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_LINE_CHARS,
  API_RATE_LIMITS,
  callerEmail,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { roleSkipsPracticeQuota } from "@/lib/access";
import { promptMatchesRolledClauseForm } from "@/lib/engine/clause-coordination";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { frameRequiresLine2, getFrameCode } from "@/lib/engine/constraints";
import { analyzeDrillSubmission } from "@/lib/grade-match";
import { gradeDrillResponse } from "@/lib/llm/grader";
import { judgeNaturalFrench } from "@/lib/llm/natural-french-gate";
import { generateVerbReferenceTable } from "@/lib/llm/verb-reference-table";
import { sharedDrillCatalogKey } from "@/lib/shared-catalog";
import { PromptRenderOutputSchema, type RollResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const GradeRequestSchema = z.object({
  roll: z.record(z.string(), z.unknown()),
  prompt: PromptRenderOutputSchema,
  userLine1: z.string().max(API_MAX_LINE_CHARS),
  userLine2: z.string().max(API_MAX_LINE_CHARS),
  fromReplay: z.boolean().optional(),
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
    const viewerId = viewerDataKey(caller);
    if (!roleSkipsPracticeQuota(caller.role) && !consumeDailyGrade(viewerId)) {
      return jsonPrivate(
        { error: "Daily check-answer limit reached. Come back tomorrow." },
        { status: 429 }
      );
    }
    const aligned = alignDrillToClozePolarity(
      incomingRoll,
      parsed.data.prompt,
      getAllNodesForViewer(viewerId)
    );
    const { roll, prompt } = aligned;
    const config = getEngineConfigForViewer(viewerId);
    const catalog = getSharedDrill(sharedDrillCatalogKey(roll));
    const analysis = analyzeDrillSubmission({
      roll,
      canonicalLine1: prompt.expected_line1_canonical,
      canonicalLine2: prompt.expected_line2_canonical,
      userLine1,
      userLine2,
    });
    const line2Needed = frameRequiresLine2(getFrameCode(roll.syntactic_frame));
    const mechanicallyCorrect =
      analysis.line1Correct && (!line2Needed || analysis.line2Correct);

    const { data: grade, provider } = await gradeDrillResponse({
      roll,
      prompt,
      userLine1,
      userLine2,
      mechanicalOnly: Boolean(catalog?.approved && mechanicallyCorrect),
    });

    const attemptId = recordDrillAttempt({
      viewerId,
      roll,
      prompt,
      userLine1,
      userLine2,
      grade,
      countsForStreak: !parsed.data.fromReplay,
    });

    const weightUpdates = applyCreditAssignment({
      errorNodes: grade.error_nodes,
      masteredNodes: grade.mastered_nodes,
      decayAlpha: config.decay_alpha,
      viewerId,
    });

    const conjugationTable =
      catalog?.conjugationTable ?? (await generateVerbReferenceTable(roll));
    saveSharedDrillConjugationTable(roll, conjugationTable);

    if (grade.is_correct && !catalog?.approved && promptMatchesRolledClauseForm(prompt, roll)) {
      try {
        const verdict = await judgeNaturalFrench(prompt, roll);
        if (verdict.decision === "approve") {
          approveSharedDrill({
            roll,
            prompt,
            conjugationTable,
            approvedBy: callerEmail(caller),
          });
        }
      } catch (err) {
        console.error("[drill-grade] catalog approve failed:", err);
      }
    }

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
