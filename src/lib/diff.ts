export interface DiffToken {
  text: string;
  status: "equal" | "added" | "removed";
}

/**
 * Simple word-level LCS diff between user text and canonical French text
 * to highlight exact inflection, auxiliary, clitic, and agreement mismatches.
 */
export function diffFrenchWords(userText: string, canonicalText: string): DiffToken[] {
  const a = userText.trim().split(/\s+/).filter(Boolean);
  const b = canonicalText.trim().split(/\s+/).filter(Boolean);

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[.!?,;]+$/g, "");

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (norm(a[i]) === norm(b[j])) {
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
    if (norm(a[i]) === norm(b[j])) {
      tokens.push({ text: b[j], status: "equal" });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ text: a[i], status: "removed" });
      i++;
    } else {
      tokens.push({ text: b[j], status: "added" });
      j++;
    }
  }

  while (i < m) {
    tokens.push({ text: a[i], status: "removed" });
    i++;
  }
  while (j < n) {
    tokens.push({ text: b[j], status: "added" });
    j++;
  }

  return tokens;
}
