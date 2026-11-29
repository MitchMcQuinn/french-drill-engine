import { NextResponse } from "next/server";
import { z } from "zod";
import { generateApprovedDrill } from "@/lib/llm/generate-drill";
import { parseForceNaturalGateDenies } from "@/lib/llm/natural-french-gate";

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
    forceNaturalGateDenies: z.union([z.number(), z.string()]).optional(),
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
    const gated = await generateApprovedDrill(
      options
        ? {
            ...options,
            forceNaturalGateDenies: parseForceNaturalGateDenies(options.forceNaturalGateDenies),
          }
        : undefined
    );

    return NextResponse.json({
      roll: gated.payload.roll,
      prompt: gated.payload.prompt,
      llm_provider: gated.payload.llm_provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate drill.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
