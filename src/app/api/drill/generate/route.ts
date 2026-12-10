import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { DailyGenerateLimitError, getAppUserLevelId } from "@/db/repository";
import { roleSkipsPracticeQuota } from "@/lib/access";
import { generateApprovedDrill } from "@/lib/llm/generate-drill";
import { parseForceNaturalGateDenies } from "@/lib/llm/natural-french-gate";

export const dynamic = "force-dynamic";

const idField = z.string().min(1).max(API_MAX_ID_CHARS);

const GenerateRequestSchema = z
  .object({
    forceClauseNodeId: idField.optional(),
    forceTenseNodeId: idField.optional(),
    forceFrameNodeId: idField.optional(),
    forceVerbNodeId: idField.optional(),
    forceNounNodeId: idField.optional(),
    forceSubjectNodeId: idField.optional(),
    forceAdverbNodeId: idField.optional(),
    forceDeterminerMode: z.enum(["definite", "indefinite", "indefinite_partitive"]).optional(),
    forceNaturalGateDenies: z.union([z.number(), z.string().max(8)]).optional(),
  })
  .optional();

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "drill-generate", API_RATE_LIMITS.drillGenerate);
  if (caller instanceof Response) return caller;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;

    const parsed = GenerateRequestSchema.safeParse(body.value);
    const options = parsed.success ? parsed.data : undefined;
    const levelId = caller.email ? getAppUserLevelId(caller.email) : null;
    const gated = await generateApprovedDrill(
      options
        ? {
            ...options,
            forceNaturalGateDenies: parseForceNaturalGateDenies(options.forceNaturalGateDenies),
            viewerId: viewerDataKey(caller),
            levelId,
            skipDailyQuota: roleSkipsPracticeQuota(caller.role),
          }
        : {
            viewerId: viewerDataKey(caller),
            levelId,
            skipDailyQuota: roleSkipsPracticeQuota(caller.role),
          }
    );

    return jsonPrivate({
      roll: gated.payload.roll,
      prompt: gated.payload.prompt,
      llm_provider: gated.payload.llm_provider,
    });
  } catch (err) {
    if (err instanceof DailyGenerateLimitError) {
      return jsonPrivate(
        { error: "Daily new-exercise limit reached. Try a cached drill later, or come back tomorrow." },
        { status: 429 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to generate drill.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
