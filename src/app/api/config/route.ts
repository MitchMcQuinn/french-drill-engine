import { z } from "zod";
import {
  getEngineConfigForViewer,
  resetViewerPractice,
  updateEngineConfigForViewer,
} from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { GUARDRAIL_RANGES } from "@/lib/config-ux";
import { getGeminiModelName, isGeminiConfigured } from "@/lib/llm/client";

export const dynamic = "force-dynamic";

const PatchConfigSchema = z.object({
  dynamic_floor_pct: z
    .number()
    .min(GUARDRAIL_RANGES.floorPct.min)
    .max(GUARDRAIL_RANGES.floorPct.max)
    .optional(),
  dynamic_ceiling_pct: z
    .number()
    .min(GUARDRAIL_RANGES.ceilingPct.min)
    .max(GUARDRAIL_RANGES.ceilingPct.max)
    .optional(),
  decay_alpha: z
    .number()
    .min(GUARDRAIL_RANGES.adaptationPct.min / 100)
    .max(GUARDRAIL_RANGES.adaptationPct.max / 100)
    .optional(),
  reset_weights: z.boolean().optional(),
});

function llmPayload() {
  return {
    provider: "gemini" as const,
    configured: isGeminiConfigured(),
    model: getGeminiModelName(),
  };
}

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "config-read", API_RATE_LIMITS.configRead);
  if (caller instanceof Response) return caller;
  return jsonPrivate({
    config: getEngineConfigForViewer(viewerDataKey(caller)),
    llm: llmPayload(),
  });
}

export async function PATCH(request: Request) {
  const caller = await requireApiCaller(request, "config-write", API_RATE_LIMITS.configWrite);
  if (caller instanceof Response) return caller;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = PatchConfigSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid config update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const viewerId = viewerDataKey(caller);
    if (parsed.data.reset_weights) {
      resetViewerPractice(viewerId);
    }

    const config = updateEngineConfigForViewer(viewerId, parsed.data);

    return jsonPrivate({
      config,
      llm: llmPayload(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update config.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
