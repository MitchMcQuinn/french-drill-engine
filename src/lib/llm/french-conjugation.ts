/**
 * Deterministic fallback conjugator for simple tenses.
 * Gemini is the source of truth in production; this keeps offline / test drills
 * grammatical for regular -er / -re verbs (descendre, parler).
 */
const ETRE_PRESENT: Record<string, string> = {
  "1_sg": "suis",
  "2_sg": "es",
  "3_sg": "est",
  "1_pl": "sommes",
  "2_pl": "êtes",
  "3_pl": "sont",
};

const ETRE_IMPARFAIT: Record<string, string> = {
  "1_sg": "étais",
  "2_sg": "étais",
  "3_sg": "était",
  "1_pl": "étions",
  "2_pl": "étiez",
  "3_pl": "étaient",
};

const ETRE_IMPERATIVE: Record<string, string> = {
  "2_sg": "sois",
  "1_pl": "soyons",
  "2_pl": "soyez",
};

const AVOIR_PRESENT: Record<string, string> = {
  "1_sg": "ai",
  "2_sg": "as",
  "3_sg": "a",
  "1_pl": "avons",
  "2_pl": "avez",
  "3_pl": "ont",
};

const AVOIR_IMPARFAIT: Record<string, string> = {
  "1_sg": "avais",
  "2_sg": "avais",
  "3_sg": "avait",
  "1_pl": "avions",
  "2_pl": "aviez",
  "3_pl": "avaient",
};

const AVOIR_IMPERATIVE: Record<string, string> = {
  "2_sg": "aie",
  "1_pl": "ayons",
  "2_pl": "ayez",
};

const ALLER_PRESENT: Record<string, string> = {
  "1_sg": "vais",
  "2_sg": "vas",
  "3_sg": "va",
  "1_pl": "allons",
  "2_pl": "allez",
  "3_pl": "vont",
};

const ALLER_IMPERATIVE: Record<string, string> = {
  "2_sg": "va",
  "1_pl": "allons",
  "2_pl": "allez",
};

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

  if (clean === "être") {
    if (tenseCode === "imparfait") return `${ETRE_IMPARFAIT[key] ?? "était"}${suffix}`;
    if (tenseCode === "imperatif_present") return `${ETRE_IMPERATIVE[key] ?? "sois"}${suffix}`;
    return `${ETRE_PRESENT[key] ?? "est"}${suffix}`;
  }
  if (clean === "avoir") {
    if (tenseCode === "imparfait") return `${AVOIR_IMPARFAIT[key] ?? "avait"}${suffix}`;
    if (tenseCode === "imperatif_present") return `${AVOIR_IMPERATIVE[key] ?? "aie"}${suffix}`;
    return `${AVOIR_PRESENT[key] ?? "a"}${suffix}`;
  }
  if (clean === "aller") {
    if (tenseCode === "imparfait") {
      const endings: Record<string, string> = {
        "1_sg": "allais",
        "2_sg": "allais",
        "3_sg": "allait",
        "1_pl": "allions",
        "2_pl": "alliez",
        "3_pl": "allaient",
      };
      return `${endings[key] ?? "allait"}${suffix}`;
    }
    if (tenseCode === "imperatif_present") return `${ALLER_IMPERATIVE[key] ?? "va"}${suffix}`;
    return `${ALLER_PRESENT[key] ?? "va"}${suffix}`;
  }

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
