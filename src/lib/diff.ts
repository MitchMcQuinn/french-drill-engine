import {
  findSubjectSpan,
  foldAccents,
  isAuxiliaryToken,
  isParticipleAccentMismatch,
  subjectAliasFromLemma,
  tokenizeFrench,
  type SubjectAlias,
} from "@/lib/grade-match";
import { coerceNegatedObjectArticle } from "@/lib/engine/naturalness";
import type { NodeRecord } from "@/lib/types";

export interface DiffToken {
  text: string;
  status: "equal" | "added" | "removed";
}

export interface DiffOptions {
  subjectLemma?: string;
  subjectPronoun?: string;
  complementNoun?: NodeRecord | null;
  articleOfNegation?: boolean;
  pastParticiple?: string;
}

const SUBJECT_PLACEHOLDER = "__SUBJ__";

function aliasFromOptions(options?: DiffOptions): SubjectAlias | null {
  if (!options?.subjectLemma || !options.subjectPronoun) return null;
  return subjectAliasFromLemma(options.subjectLemma, options.subjectPronoun);
}

function collapseForDiff(
  tokens: string[],
  alias: SubjectAlias | null
): { keys: string[]; display: string[] } {
  if (!alias) {
    return { keys: tokens, display: tokens };
  }

  const keys: string[] = [];
  const display: string[] = [];
  let i = 0;
  let didSubject = false;
  while (i < tokens.length) {
    if (!didSubject) {
      const span = findSubjectSpan(tokens, i, alias);
      if (span) {
        keys.push(SUBJECT_PLACEHOLDER);
        display.push(tokens.slice(i, i + span.length).join(" "));
        i += span.length;
        didSubject = true;
        continue;
      }
    }
    keys.push(tokens[i]);
    display.push(tokens[i]);
    i += 1;
  }
  return { keys, display };
}

const MOVEABLE_CLITICS = new Set(["y", "en"]);

function foldedDiffKey(token: string): string {
  return foldAccents(
    token
      .toLowerCase()
      .replace(/[’']/g, "'")
      .replace(/[.!?,;]+$/g, "")
  );
}

function firstCliticIndex(keys: string[], clitic: string): number {
  return keys.findIndex((k) => foldedDiffKey(k) === clitic);
}

/**
 * y / en that sit on different sides of the auxiliary (or at different
 * indices when no aux is present) must not LCS-match, or the move vanishes
 * and only the aux substitution is painted.
 */
function shiftedClitics(userKeys: string[], canonicalKeys: string[]): Set<string> {
  const shifted = new Set<string>();
  const userAux = userKeys.findIndex((k) => isAuxiliaryToken(k));
  const canonAux = canonicalKeys.findIndex((k) => isAuxiliaryToken(k));

  for (const clitic of MOVEABLE_CLITICS) {
    const ui = firstCliticIndex(userKeys, clitic);
    const ci = firstCliticIndex(canonicalKeys, clitic);
    if (ui < 0 || ci < 0) continue;
    if (userAux >= 0 && canonAux >= 0) {
      if (ui - userAux !== ci - canonAux) shifted.add(clitic);
    } else if (ui !== ci) {
      shifted.add(clitic);
    }
  }
  return shifted;
}

function decorateMovedClitics(
  keys: string[],
  side: "user" | "canonical",
  shifted: Set<string>
): string[] {
  const seen = new Set<string>();
  let auxDecorated = false;
  return keys.map((key) => {
    const clitic = foldedDiffKey(key);
    if (shifted.has(clitic) && !seen.has(clitic)) {
      seen.add(clitic);
      return `__CLITIC_${side}_${clitic}__`;
    }
    // When a clitic jumped over the auxiliary, do not let the two aux
    // copies LCS-match either — that is the “aux-only paint” failure.
    if (shifted.size > 0 && !auxDecorated && isAuxiliaryToken(key)) {
      auxDecorated = true;
      return `__AUX_${side}__`;
    }
    return key;
  });
}

/**
 * Simple word-level LCS diff between user text and canonical French text
 * to highlight exact inflection, auxiliary, clitic, and agreement mismatches.
 *
 * When a subject lemma/pronoun pair is provided, a named NP subject and the
 * matching subject pronoun (elles / ils / …) are treated as the same token
 * so a valid pronominalization is not marked extra/wrong.
 *
 * A clitic y / en that changed position is treated as a deletion plus an
 * insertion so the move is visible instead of collapsing into an equal token.
 */
export function diffFrenchWords(
  userText: string,
  canonicalText: string,
  options?: DiffOptions
): DiffToken[] {
  const compareUser =
    options?.articleOfNegation && options.complementNoun
      ? coerceNegatedObjectArticle(userText, options.complementNoun, "user")
      : userText;
  const compareCanonical =
    options?.articleOfNegation && options.complementNoun
      ? coerceNegatedObjectArticle(canonicalText, options.complementNoun, "canonical")
      : canonicalText;
  const rawA = tokenizeFrench(compareUser);
  const rawB = tokenizeFrench(compareCanonical);
  const alias = aliasFromOptions(options);
  const collapsedA = collapseForDiff(rawA, alias);
  const collapsedB = collapseForDiff(rawB, alias);

  const shifted = shiftedClitics(collapsedA.keys, collapsedB.keys);
  const a = decorateMovedClitics(collapsedA.keys, "user", shifted);
  const b = decorateMovedClitics(collapsedB.keys, "canonical", shifted);

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  const pastParticiple = options?.pastParticiple;
  const normExact = (s: string) =>
    s.toLowerCase().replace(/[’']/g, "'").replace(/[.!?,;]+$/g, "");
  const tokensMatch = (left: string, right: string) => {
    if (isParticipleAccentMismatch(left, right, pastParticiple)) {
      return normExact(left) === normExact(right);
    }
    return foldAccents(normExact(left)) === foldAccents(normExact(right));
  };

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (tokensMatch(a[i] ?? "", b[j] ?? "")) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (tokensMatch(a[i] ?? "", b[j] ?? "")) {
      tokens.push({ text: collapsedA.display[i] ?? b[j], status: "equal" });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ text: collapsedA.display[i] ?? a[i], status: "removed" });
      i++;
    } else {
      tokens.push({ text: collapsedB.display[j] ?? b[j], status: "added" });
      j++;
    }
  }

  while (i < m) {
    tokens.push({ text: collapsedA.display[i] ?? a[i], status: "removed" });
    i++;
  }
  while (j < n) {
    tokens.push({ text: collapsedB.display[j] ?? b[j], status: "added" });
    j++;
  }

  return tokens;
}
