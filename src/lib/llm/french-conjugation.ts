/**
 * Deterministic fallback conjugator for simple tenses.
 * Gemini is the source of truth in production; this keeps offline / test drills
 * grammatical for regular -er / -re verbs (descendre, parler).
 */
export function conjugateSimpleTense(
  infinitive: string,
  tenseCode: string,
  person: 1 | 2 | 3,
  number: "sg" | "pl"
): string {
  const clean = infinitive.replace(/^(se\s+|s')/i, "").split(" ")[0];
  const rest = infinitive.replace(/^(se\s+|s')/i, "").split(" ").slice(1).join(" ");
  const suffix = rest ? ` ${rest}` : "";
  const key = `${person}_${number}`;

  if (tenseCode === "imparfait") {
    const stem = clean.endsWith("er")
      ? clean.slice(0, -2)
      : clean.endsWith("re")
        ? clean.slice(0, -2)
        : clean.slice(0, -2);
    const endings: Record<string, string> = {
      "1_sg": "ais",
      "2_sg": "ais",
      "3_sg": "ait",
      "1_pl": "ions",
      "2_pl": "iez",
      "3_pl": "aient",
    };
    return `${stem}${endings[key] ?? "ait"}${suffix}`;
  }

  // indicatif présent or impératif présent
  if (clean.endsWith("er")) {
    const stem = clean.slice(0, -2);
    const endings: Record<string, string> = {
      "1_sg": "e",
      "2_sg": tenseCode === "imperatif_present" ? "e" : "es",
      "3_sg": "e",
      "1_pl": "ons",
      "2_pl": "ez",
      "3_pl": "ent",
    };
    return `${stem}${endings[key] ?? "e"}${suffix}`;
  }

  // Basic -re / -ir fallback
  const stem = clean.slice(0, -2);
  const endings: Record<string, string> = {
    "1_sg": "s",
    "2_sg": "s",
    "3_sg": clean.endsWith("dre") ? "" : "t",
    "1_pl": "ons",
    "2_pl": "ez",
    "3_pl": "ent",
  };
  return `${stem}${endings[key] ?? ""}${suffix}`;
}
