import {
  findSubjectSpan,
  foldAccents,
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

/**
 * Simple word-level LCS diff between user text and canonical French text
 * to highlight exact inflection, auxiliary, clitic, and agreement mismatches.
 *
 * When a subject lemma/pronoun pair is provided, a named NP subject and the
 * matching subject pronoun (elles / ils / …) are treated as the same token
 * so a valid pronominalization is not marked extra/wrong.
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

  const a = collapsedA.keys;
  const b = collapsedB.keys;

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
