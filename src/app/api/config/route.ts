import { NextResponse } from "next/server";
import { z } from "zod";
import {
  applyPhasePreset,
  getEngineConfig,
  resetSeedWeights,
  updateEngineConfig,
} from "@/db/repository";
import { getGeminiModelName, isGeminiConfigured } from "@/lib/llm/client";
import { WEIGHTING_MODES } from "@/lib/types";

const PatchConfigSchema = z.object({
  mode: z.enum(WEIGHTING_MODES).optional(),
  dynamic_floor_pct: z.number().min(1).max(25).optional(),
  dynamic_ceiling_pct: z.number().min(20).max(80).optional(),
  decay_alpha: z.number().min(0.05).max(0.8).optional(),
  active_phase: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  apply_phase_preset: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  reset_weights: z.boolean().optional(),
});

export async function GET() {
  return NextResponse.json({
    config: getEngineConfig(),
    llm: {
      provider: "gemini",
      configured: isGeminiConfigured(),
      model: getGeminiModelName(),
    },
  });
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = PatchConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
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

    return NextResponse.json({
      config,
      llm: {
        provider: "gemini",
        configured: isGeminiConfigured(),
        model: getGeminiModelName(),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update config.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
