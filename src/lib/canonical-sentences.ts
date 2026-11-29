import type { GradeOutput, PromptRenderOutput } from "@/lib/types";

/** Same join the fallback grader has always used for Analytics Canonical. */
export function formatCanonicalSentences(line1: string, line2: string): string {
  return `${line1.trim()}  →  ${line2.trim()}`;
}

/**
 * Gemini sometimes dumps grader prose into canonical_correction (novice-test
 * Analytics: "Line 2 should have past participle agreement…").
 */
export function looksLikeFeedbackProse(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^line\s+[12]\b/i.test(t) && /\b(should|needs|used|lacks|must)\b/i.test(t)) return true;
  if (/\bshould have\b/i.test(t)) return true;
  if (/\b(past participle agreement|resulting in)\b/i.test(t) && !/\s+→\s+/.test(t)) return true;
  return false;
}

function sentenceOrFallback(candidate: string, expected: string): string {
  const t = candidate.trim();
  const fallback = expected.trim();
  if (!t || looksLikeFeedbackProse(t)) return fallback || t;
  return t;
}

/** Force grade canonical fields to the actual Line 1 / Line 2 sentences. */
export function pinGradeCanonicalSentences(
  grade: GradeOutput,
  prompt: Pick<PromptRenderOutput, "expected_line1_canonical" | "expected_line2_canonical">
): GradeOutput {
  const line1 = sentenceOrFallback(grade.canonical_line1, prompt.expected_line1_canonical);
  const line2 = sentenceOrFallback(grade.canonical_line2, prompt.expected_line2_canonical);
  return {
    ...grade,
    canonical_line1: line1,
    canonical_line2: line2,
    canonical_correction: formatCanonicalSentences(line1, line2),
  };
}

function canonicalFromPromptJson(promptJson?: string | null): string | null {
  if (!promptJson) return null;
  try {
    const prompt = JSON.parse(promptJson) as Partial<PromptRenderOutput>;
    const line1 =
      typeof prompt.expected_line1_canonical === "string"
        ? prompt.expected_line1_canonical.trim()
        : "";
    const line2 =
      typeof prompt.expected_line2_canonical === "string"
        ? prompt.expected_line2_canonical.trim()
        : "";
    if (line1 && line2) return formatCanonicalSentences(line1, line2);
  } catch {
    return null;
  }
  return null;
}

/**
 * Analytics Canonical box: prefer the prompt's expected sentences so older
 * rows that stored grader prose still display French, not feedback.
 */
export function analyticsCanonicalFromAttempt(params: {
  storedCanonical: string;
  promptJson?: string | null;
}): string {
  const fromPrompt = canonicalFromPromptJson(params.promptJson);
  if (fromPrompt) return fromPrompt;
  const stored = params.storedCanonical.trim();
  if (looksLikeFeedbackProse(stored)) {
    const resulting = stored.match(/resulting in ['«"](.+)['»"]\.?\s*$/i);
    if (resulting?.[1]) return resulting[1].trim();
    const quoted = stored.match(/['«"]([^'"»]{10,})['»"]/);
    if (quoted?.[1] && /[àâéèêëîïôùûüçœ]/i.test(quoted[1])) {
      return quoted[1].trim();
    }
  }
  return stored;
}
