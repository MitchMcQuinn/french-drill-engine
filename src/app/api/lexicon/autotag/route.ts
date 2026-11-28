import { NextResponse } from "next/server";
import { z } from "zod";
import { autoTagVocabulary } from "@/lib/llm/auto-tagger";

const AutoTagRequestSchema = z.object({
  rawWord: z.string().min(1),
  categoryHint: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = AutoTagRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a French word to auto-tag." },
        { status: 400 }
      );
    }

    const { data, provider } = await autoTagVocabulary({
      rawWord: parsed.data.rawWord,
      categoryHint: parsed.data.categoryHint,
    });

    return NextResponse.json({
      tagged: data,
      llm_provider: provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Auto-tagger failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
