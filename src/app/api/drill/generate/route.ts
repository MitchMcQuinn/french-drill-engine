import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllNodes, getEngineConfig } from "@/db/repository";
import { alignDrillToClozePolarity } from "@/lib/engine/clause-polarity";
import { executeSixStageRoll } from "@/lib/engine/dice-roll";
import { renderDrillPrompt } from "@/lib/llm/prompt-renderer";

const GenerateRequestSchema = z
  .object({
    forceClauseNodeId: z.string().optional(),
    forceTenseNodeId: z.string().optional(),
    forceFrameNodeId: z.string().optional(),
    forceVerbNodeId: z.string().optional(),
    forceNounNodeId: z.string().optional(),
    forceSubjectNodeId: z.string().optional(),
    forceAdverbNodeId: z.string().optional(),
    forceDeterminerMode: z.enum(["definite", "indefinite", "indefinite_partitive"]).optional(),
  })
  .optional();

export async function POST(request: Request) {
  try {
    let body: unknown = undefined;
    try {
      const text = await request.text();
      if (text.trim()) body = JSON.parse(text);
    } catch {
      body = undefined;
    }

    const parsed = GenerateRequestSchema.safeParse(body);
    const options = parsed.success ? parsed.data : undefined;

    const allNodes = getAllNodes();
    const config = getEngineConfig();
    const roll = executeSixStageRoll(allNodes, config, options);
    const { data: prompt, provider } = await renderDrillPrompt(roll);
    const aligned = alignDrillToClozePolarity(roll, prompt, allNodes);

    return NextResponse.json({
      roll: aligned.roll,
      prompt: aligned.prompt,
      llm_provider: provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate drill.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
