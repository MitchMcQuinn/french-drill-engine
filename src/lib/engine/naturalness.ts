import type {
  NodeRecord,
  PromptRenderOutput,
  RollResult,
  SyntacticFrameMetadata,
} from "@/lib/types";
import { getFrameCode, getNounMeta, getVerbMeta } from "./constraints";

export type TransitiveDeterminerMode = "definite" | "indefinite" | "indefinite_partitive";

const COUNTABLE_TAGS = new Set([
  "#portable_object",
  "#tool",
  "#pet",
  "#vehicle",
  "#human",
  "#event",
  "#location",
  "#stairs_path",
]);

const MASS_HINT_TAGS = new Set(["#food", "#abstract", "#topic"]);

const PARTITIVE_ARTICLE_RE = /^(du|de la|de l['’])$/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function determinerTriggersEn(
  mode: RollResult["determiner_mode"]
): boolean {
  return mode === "indefinite" || mode === "indefinite_partitive";
}

export function inferNounCountability(noun: NodeRecord): "countable" | "mass" {
  const meta = getNounMeta(noun);
  if (meta.countability === "mass" || meta.countability === "countable") {
    return meta.countability;
  }
  if (meta.partitive_ok === true && !meta.semantic_tags.some((t) => COUNTABLE_TAGS.has(t))) {
    return "mass";
  }
  if (meta.semantic_tags.some((t) => COUNTABLE_TAGS.has(t))) {
    return "countable";
  }
  if (meta.semantic_tags.some((t) => MASS_HINT_TAGS.has(t)) && meta.number === "sg") {
    return "mass";
  }
  return "countable";
}

export function nounAllowsPartitiveReading(noun: NodeRecord): boolean {
  const meta = getNounMeta(noun);
  if (meta.partitive_ok === true) return true;
  if (meta.partitive_ok === false) return false;
  if (meta.number === "pl") return true;
  return inferNounCountability(noun) === "mass";
}

/**
 * Partitive du/de la as a DIRECT OBJECT is attested for mass/food
 * (acheter du fromage) but not for discrete count nouns
 * (descendre du dictionnaire — sounds like "come down from the dictionary").
 */
export function allowsPartitiveDirectObject(
  verb: NodeRecord,
  noun: NodeRecord,
  frameCode: SyntacticFrameMetadata["code"]
): boolean {
  if (frameCode !== "labile_transitive" && frameCode !== "standard_transitive") {
    return false;
  }
  const nounMeta = getNounMeta(noun);
  if (nounMeta.number === "pl") return true;
  if (getVerbMeta(verb).forbids_partitive_object) return false;
  return nounAllowsPartitiveReading(noun);
}

export function resolveTransitiveDeterminerMode(params: {
  wantEnTrigger: boolean;
  verb: NodeRecord;
  noun: NodeRecord;
  frameCode: SyntacticFrameMetadata["code"];
}): TransitiveDeterminerMode {
  if (!params.wantEnTrigger) return "definite";
  if (allowsPartitiveDirectObject(params.verb, params.noun, params.frameCode)) {
    return "indefinite_partitive";
  }
  return "indefinite";
}

export function indefiniteArticleForNoun(noun: NodeRecord): string {
  const meta = getNounMeta(noun);
  if (meta.number === "pl") return "des";
  return meta.gender === "F" ? "une" : "un";
}

export function partitiveArticleForNoun(noun: NodeRecord): string {
  const meta = getNounMeta(noun);
  if (meta.number === "pl") return "des";
  if (meta.elision) return "de l'";
  return meta.gender === "F" ? "de la" : "du";
}

export function isPartitiveArticle(article: string): boolean {
  return PARTITIVE_ARTICLE_RE.test(article.trim());
}

const OBJECT_NP_ARTICLE =
  "(du|des|de la|de l['’]|un|une|le|la|les|l['’]|ce|cet|cette|ces|son|sa|ses|mon|ma|mes|ton|ta|tes)";

export function objectNpPattern(noun: NodeRecord): RegExp {
  const lemma = escapeRegExp(noun.lemma);
  const plural = getNounMeta(noun).plural_form;
  const forms = plural && plural !== noun.lemma ? `${lemma}|${escapeRegExp(plural)}` : lemma;
  return new RegExp(`${OBJECT_NP_ARTICLE}\\s*(${forms})`, "gi");
}

export function extractObjectArticle(text: string, noun: NodeRecord): string | null {
  const match = objectNpPattern(noun).exec(text);
  return match?.[1] ?? null;
}

export interface NaturalnessIssue {
  code: string;
  detail: string;
}

export function evaluateRollNaturalness(roll: RollResult): NaturalnessIssue[] {
  const issues: NaturalnessIssue[] = [];
  const frameCode = getFrameCode(roll.syntactic_frame);
  if (
    (frameCode === "labile_transitive" || frameCode === "standard_transitive") &&
    roll.complement_noun &&
    roll.determiner_mode === "indefinite_partitive" &&
    !allowsPartitiveDirectObject(roll.verb, roll.complement_noun, frameCode)
  ) {
    issues.push({
      code: "partitive_cod_on_countable",
      detail: `${roll.verb.lemma} + ${roll.complement_phrase ?? roll.complement_noun.lemma}`,
    });
  }
  return issues;
}

export function evaluatePromptNaturalness(
  prompt: PromptRenderOutput,
  roll: RollResult
): NaturalnessIssue[] {
  const issues = evaluateRollNaturalness(roll);
  const frameCode = getFrameCode(roll.syntactic_frame);
  const noun = roll.complement_noun;
  if (
    !noun ||
    (frameCode !== "labile_transitive" && frameCode !== "standard_transitive")
  ) {
    return issues;
  }

  const surfaces = [
    prompt.line1_prompt,
    prompt.expected_line1_canonical,
    prompt.line2_instruction,
  ];
  const partitiveForbidden = !allowsPartitiveDirectObject(roll.verb, noun, frameCode);

  if (partitiveForbidden) {
    for (const text of surfaces) {
      const article = extractObjectArticle(text, noun);
      if (article && isPartitiveArticle(article)) {
        issues.push({
          code: "prompt_partitive_cod",
          detail: `«${article} ${noun.lemma}» in "${text}"`,
        });
      }
    }
  }

  const line2 = prompt.expected_line2_canonical.toLowerCase();
  const usesEn = /\bn'en\b/.test(line2) || /\ben\s+(ont|a|as|ai|avons|avez|avait|avaient|avais|aviez|avions)\b/.test(line2);
  const wantsDefiniteClitic = roll.target_clitics.some((c) => c === "le" || c === "la" || c === "les");
  if (roll.determiner_mode === "definite" && wantsDefiniteClitic && usesEn) {
    issues.push({
      code: "line2_en_for_definite_object",
      detail: prompt.expected_line2_canonical,
    });
  }

  return issues;
}

function replaceObjectNp(text: string, noun: NodeRecord, replacement: string): string {
  return text.replace(objectNpPattern(noun), replacement);
}

function replaceObjectClitic(text: string, clitic: string): string {
  const elided = clitic === "le" || clitic === "la";
  return text
    .replace(/\bn'en\s+/gi, elided ? "ne l'" : `ne ${clitic} `)
    .replace(/\bne en\s+/gi, elided ? "ne l'" : `ne ${clitic} `)
    .replace(/\ben\s+(ont|a|as|ai|avons|avez|avait|avaient|avais|aviez|avions)\b/gi, (_, aux: string) =>
      elided ? `l'${aux}` : `${clitic} ${aux}`
    );
}

/**
 * Rewrites rendered Line 1/2 so a countable COD never surfaces as partitive du/de la.
 * Keeps the rolled complement_phrase and target clitics as source of truth.
 */
export function repairPromptNaturalness(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  const noun = roll.complement_noun;
  const frameCode = getFrameCode(roll.syntactic_frame);
  const phrase = roll.complement_phrase?.trim();
  if (
    !noun ||
    !phrase ||
    (frameCode !== "labile_transitive" && frameCode !== "standard_transitive")
  ) {
    return prompt;
  }

  const partitiveForbidden = !allowsPartitiveDirectObject(roll.verb, noun, frameCode);
  let next: PromptRenderOutput = { ...prompt };

  const rewriteIfPartitive = (text: string): string => {
    if (!partitiveForbidden) return text;
    const article = extractObjectArticle(text, noun);
    if (article && isPartitiveArticle(article)) {
      return replaceObjectNp(text, noun, phrase);
    }
    return text;
  };

  next = {
    ...next,
    line1_prompt: rewriteIfPartitive(next.line1_prompt),
    expected_line1_canonical: rewriteIfPartitive(next.expected_line1_canonical),
    line2_instruction: rewriteIfPartitive(next.line2_instruction),
  };

  const clitic = roll.target_clitics.find((c) => c === "le" || c === "la" || c === "les");
  if (roll.determiner_mode === "definite" && clitic) {
    const line2 = next.expected_line2_canonical;
    const usesEn = /\ben\b/i.test(line2) || /n'en\b/i.test(line2);
    if (usesEn) {
      next = {
        ...next,
        expected_line2_canonical: replaceObjectClitic(line2, clitic),
      };
    }
  }

  return next;
}

export function finalizeNaturalPrompt(
  prompt: PromptRenderOutput,
  roll: RollResult
): PromptRenderOutput {
  return repairPromptNaturalness(prompt, roll);
}
