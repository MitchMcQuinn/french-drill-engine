import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_MAX_WORD_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";
import { autoTagVocabulary } from "@/lib/llm/auto-tagger";

export const dynamic = "force-dynamic";

const AutoTagRequestSchema = z.object({
  rawWord: z.string().min(1).max(API_MAX_WORD_CHARS),
  categoryHint: z.string().max(40).optional(),
});

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "lexicon-autotag", API_RATE_LIMITS.autotag);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = AutoTagRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Please provide a French word to auto-tag." },
        { status: 400 }
      );
    }

    const { data, provider } = await autoTagVocabulary({
      rawWord: parsed.data.rawWord,
      categoryHint: parsed.data.categoryHint,
    });

    return jsonPrivate({
      tagged: data,
      llm_provider: provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Auto-tagger failed.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
