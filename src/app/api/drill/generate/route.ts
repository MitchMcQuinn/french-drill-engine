import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  PRIVATE_NO_STORE,
  readJsonBody,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { DailyGenerateLimitError } from "@/db/repository";
import { roleSkipsPracticeQuota } from "@/lib/access";
import {
  decisionsEventFromRoll,
  encodeNdjsonLine,
  GENERATE_NDJSON_CONTENT_TYPE,
  type GenerateStreamEvent,
} from "@/lib/generate-progress";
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

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();
        const write = (event: GenerateStreamEvent) => {
          controller.enqueue(encoder.encode(encodeNdjsonLine(event)));
        };

        try {
          const gated = await generateApprovedDrill(
            options
              ? {
                  ...options,
                  forceNaturalGateDenies: parseForceNaturalGateDenies(
                    options.forceNaturalGateDenies
                  ),
                  viewerId: viewerDataKey(caller),
                  skipDailyQuota: roleSkipsPracticeQuota(caller.role),
                  onRollSampled: (roll) => {
                    write(decisionsEventFromRoll(roll));
                  },
                }
              : {
                  viewerId: viewerDataKey(caller),
                  skipDailyQuota: roleSkipsPracticeQuota(caller.role),
                  onRollSampled: (roll) => {
                    write(decisionsEventFromRoll(roll));
                  },
                }
          );

          write({
            type: "complete",
            roll: gated.payload.roll,
            prompt: gated.payload.prompt,
            llm_provider: gated.payload.llm_provider,
          });
          controller.close();
        } catch (err) {
          if (err instanceof DailyGenerateLimitError) {
            write({
              type: "error",
              error:
                "Daily new-exercise limit reached. Try a cached drill later, or come back tomorrow.",
            });
          } else {
            const message = err instanceof Error ? err.message : "Failed to generate drill.";
            write({ type: "error", error: message });
          }
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE,
        "Content-Type": GENERATE_NDJSON_CONTENT_TYPE,
      },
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
