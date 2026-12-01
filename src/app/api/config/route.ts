import { z } from "zod";
import {
  applyPhasePreset,
  getEngineConfig,
  resetSeedWeights,
  updateEngineConfig,
} from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
} from "@/lib/api-guard";
import { getGeminiModelName, isGeminiConfigured } from "@/lib/llm/client";
import { WEIGHTING_MODES } from "@/lib/types";

export const dynamic = "force-dynamic";

const PatchConfigSchema = z.object({
  mode: z.enum(WEIGHTING_MODES).optional(),
  dynamic_floor_pct: z.number().min(1).max(25).optional(),
  dynamic_ceiling_pct: z.number().min(20).max(80).optional(),
  decay_alpha: z.number().min(0.05).max(0.8).optional(),
  active_phase: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  apply_phase_preset: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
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
    config: getEngineConfig(),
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

    if (parsed.data.reset_weights) {
      resetSeedWeights();
    }

    let config = getEngineConfig();
    if (parsed.data.apply_phase_preset) {
      config = applyPhasePreset(parsed.data.apply_phase_preset);
    } else {
      config = updateEngineConfig(parsed.data);
    }

    return jsonPrivate({
      config,
      llm: llmPayload(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update config.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
