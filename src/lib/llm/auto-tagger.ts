import { Type, type Schema } from "@google/genai";
import { AutoTagOutputSchema, type AutoTagOutput } from "@/lib/types";
import { generateStructuredJson, isGeminiConfigured } from "./client";

const AUTO_TAG_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    category: {
      type: Type.STRING,
      enum: ["verb", "noun", "adjective", "adverb", "preposition", "determiner", "pronoun"],
    },
    lemma: { type: Type.STRING },
    gloss: { type: Type.STRING },
    gender: { type: Type.STRING, enum: ["M", "F"], nullable: true },
    number: { type: Type.STRING, enum: ["sg", "pl"], nullable: true },
    elision: { type: Type.BOOLEAN },
    plural_form: { type: Type.STRING, nullable: true },
    valency: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
        enum: [
          "intransitive_motion",
          "transitive_direct",
          "transitive_indirect",
          "reflexive",
          "impersonal",
        ],
      },
    },
    aux_intransitive: { type: Type.STRING, enum: ["être", "avoir"], nullable: true },
    aux_transitive: { type: Type.STRING, enum: ["avoir", "être"], nullable: true },
    past_participle: { type: Type.STRING, nullable: true },
    prepositions: { type: Type.ARRAY, items: { type: Type.STRING } },
    semantic_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    required_object_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    required_location_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    countability: { type: Type.STRING, enum: ["countable", "mass"], nullable: true },
    partitive_ok: { type: Type.BOOLEAN, nullable: true },
    forbids_partitive_object: { type: Type.BOOLEAN, nullable: true },
    locative_ok: { type: Type.BOOLEAN, nullable: true },
    locative_prepositions: { type: Type.ARRAY, items: { type: Type.STRING } },
    preferred_locative_prep: { type: Type.STRING, nullable: true },
  },
  required: ["category", "lemma", "gloss", "elision", "prepositions", "semantic_tags"],
};

const SYSTEM_INSTRUCTION = `You are a French computational linguist auto-tagging vocabulary items for an adaptive French syntax & conjugation drill engine.
Given a raw French word or short expression (e.g. "la cuisinière", "mourir", "descendre", "s'éloigner", "prudemment"), return clean grammatical metadata.

Rules:
- Strip leading articles ("le ", "la ", "l'", "les ", "un ", "une ", "des ") from a noun's lemma, while using them to accurately determine gender and number.
- Set elision = true if the lemma starts with a vowel (a, e, i, o, u, y, é, è, ê, à, ô, î, œ) or an h muet (like hôtel, heure, habiter), false for h aspiré (like haricot, hasard, hibou).
- For verbs:
  * Pure intransitive motion/change-of-state verbs (DR MRS VANDERTRAMP: mourir, naître, devenir, revenir, parvenir, intervenir, arriver, partir, venir, aller, rester, tomber): set valency = ["intransitive_motion"], aux_intransitive = "être", aux_transitive = null, prepositions = natural locative prepositions (e.g. ["à", "dans"] for mourir/naître/rester, ["à", "de", "dans"] for arriver/partir/venir), required_object_tags = [], and required_location_tags = ["#location"] (plus any other sensible location/context tags).
  * Labile verbs (descendre, monter, sortir, rentrer, passer, retourner, entrer): set valency = ["intransitive_motion", "transitive_direct"], aux_intransitive = "être", aux_transitive = "avoir", and populate both required_object_tags and required_location_tags.
  * Reflexive verbs (se / s'): set valency = ["reflexive"], aux_intransitive = "être", aux_transitive = null, prepositions = appropriate glue (e.g. ["de"] or ["à"]), and populate required_object_tags.
  * Standard transitive verbs: set valency = ["transitive_direct"], aux_transitive = "avoir", and populate required_object_tags accurately for that verb's meaning (never blindly include #portable_object if nonsensical).
  * Always provide the exact irregular or regular past_participle (e.g. mourir -> "mort", naître -> "né", ouvrir -> "ouvert", prendre -> "pris").
- Use semantic tags prefixed with '#' from this vocabulary when relevant: #human, #location, #portable_object, #stairs_path, #vehicle, #food, #event, #topic, #abstract, #tool, #pet.
- For nouns: set countability = "countable" for discrete objects (dictionnaire, valise, chien) and "mass" for uncountable/substance nouns (fromage, bruit, politique). Set partitive_ok = true only when "du/de la + noun" is an attested direct object (du fromage, de la tarte), false for countable objects (never "du dictionnaire" as a COD). Set locative_ok = false for stair-steps (marches) that are a COD not a "dans" PP. Institutions (hôtel, gare) prefer locative preposition à; interiors (cave, bibliothèque) prefer dans; escalier prefers de.
- For labile motion verbs used transitively (descendre, monter, sortir, rentrer, passer, retourner, entrer): set forbids_partitive_object = true.`;

interface KnownVerbFallback {
  valency: NonNullable<AutoTagOutput["valency"]>;
  aux_intransitive: "être" | "avoir" | null;
  aux_transitive: "avoir" | "être" | null;
  past_participle: string;
  prepositions: string[];
  required_object_tags: string[];
  required_location_tags: string[];
  gloss: string;
}

const KNOWN_VERBS_FALLBACK: Record<string, KnownVerbFallback> = {
  mourir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "mort",
    prepositions: ["dans", "à", "de"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to die",
  },
  naître: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "né",
    prepositions: ["dans", "à"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to be born",
  },
  devenir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "devenu",
    prepositions: ["dans"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to become",
  },
  revenir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "revenu",
    prepositions: ["de", "à"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to come back",
  },
  parvenir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "parvenu",
    prepositions: ["à"],
    required_object_tags: [],
    required_location_tags: ["#location", "#abstract"],
    gloss: "to reach / succeed in",
  },
  intervenir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "intervenu",
    prepositions: ["dans"],
    required_object_tags: [],
    required_location_tags: ["#event", "#location"],
    gloss: "to intervene",
  },
  arriver: {
    valency: ["intransitive_motion", "impersonal"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "arrivé",
    prepositions: ["à", "dans"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to arrive / to happen",
  },
  partir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "parti",
    prepositions: ["de", "vers"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to leave",
  },
  aller: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "allé",
    prepositions: ["à", "dans"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to go",
  },
  venir: {
    valency: ["intransitive_motion"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "venu",
    prepositions: ["de"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to come",
  },
  rester: {
    valency: ["intransitive_motion", "impersonal"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "resté",
    prepositions: ["dans", "à"],
    required_object_tags: [],
    required_location_tags: ["#location"],
    gloss: "to stay",
  },
  tomber: {
    valency: ["intransitive_motion", "impersonal"],
    aux_intransitive: "être",
    aux_transitive: null,
    past_participle: "tombé",
    prepositions: ["de", "dans"],
    required_object_tags: [],
    required_location_tags: ["#stairs_path", "#location"],
    gloss: "to fall",
  },
};

function fallbackAutoTag(rawWord: string, categoryHint?: string): AutoTagOutput {
  const trimmed = rawWord.trim();
  const lower = trimmed.toLowerCase();

  let gender: "M" | "F" | null = null;
  let number: "sg" | "pl" | null = "sg";
  let lemma = trimmed;
  let category: AutoTagOutput["category"] = "noun";

  if (lower.startsWith("la ") || lower.startsWith("une ")) {
    gender = "F";
    lemma = trimmed.replace(/^(la|une)\s+/i, "");
    category = "noun";
  } else if (lower.startsWith("le ") || lower.startsWith("un ")) {
    gender = "M";
    lemma = trimmed.replace(/^(le|un)\s+/i, "");
    category = "noun";
  } else if (lower.startsWith("les ") || lower.startsWith("des ")) {
    gender = lower.endsWith("es") ? "F" : "M";
    number = "pl";
    lemma = trimmed.replace(/^(les|des)\s+/i, "");
    category = "noun";
  } else if (lower.startsWith("l'")) {
    gender = lower.endsWith("e") ? "F" : "M";
    lemma = trimmed.replace(/^l'/i, "");
    category = "noun";
  } else if (lower.startsWith("se ") || lower.startsWith("s'")) {
    category = "verb";
  } else if (/(er|ir|re|oir)$/.test(lower) && !lower.endsWith("eur") && !lower.endsWith("ière")) {
    category = "verb";
  } else if (lower.endsWith("ment")) {
    category = "adverb";
  }

  if (
    categoryHint &&
    ["verb", "noun", "adjective", "adverb", "preposition", "determiner", "pronoun"].includes(
      categoryHint
    )
  ) {
    category = categoryHint as AutoTagOutput["category"];
  }

  const checkElisionWord = lemma.replace(/^(se\s+|s')/i, "");
  const elision = /^[aeiouyhàâéèêëîïôùûœ]/i.test(checkElisionWord);

  if (category === "verb") {
    const known = KNOWN_VERBS_FALLBACK[lemma.toLowerCase()];
    if (known) {
      return AutoTagOutputSchema.parse({
        category: "verb",
        lemma,
        gloss: known.gloss,
        gender: null,
        number: null,
        elision,
        plural_form: null,
        valency: known.valency,
        aux_intransitive: known.aux_intransitive,
        aux_transitive: known.aux_transitive,
        past_participle: known.past_participle,
        prepositions: known.prepositions,
        semantic_tags: [],
        required_object_tags: known.required_object_tags,
        required_location_tags: known.required_location_tags,
      });
    }

    const isReflexive = /^(se\s+|s')/i.test(lemma);
    const stem = lemma.replace(/^(se\s+|s')/i, "");
    const pp = stem.endsWith("er")
      ? stem.slice(0, -2) + "é"
      : stem.endsWith("ir")
      ? stem.slice(0, -2) + "i"
      : stem.endsWith("re")
      ? stem.slice(0, -2) + "u"
      : stem;

    return AutoTagOutputSchema.parse({
      category: "verb",
      lemma,
      gloss: `(auto-tagged verb: ${lemma})`,
      gender: null,
      number: null,
      elision,
      plural_form: null,
      valency: isReflexive ? ["reflexive"] : ["transitive_direct"],
      aux_intransitive: isReflexive ? "être" : null,
      aux_transitive: isReflexive ? null : "avoir",
      past_participle: pp,
      prepositions: isReflexive ? ["de"] : [],
      semantic_tags: [],
      required_object_tags: ["#abstract"],
      required_location_tags: ["#location"],
      forbids_partitive_object: [
        "descendre",
        "monter",
        "sortir",
        "rentrer",
        "passer",
        "retourner",
        "entrer",
      ].includes(lemma.toLowerCase()),
    });
  }

  const inferredGender = gender ?? (lemma.endsWith("e") || lemma.endsWith("ion") ? "F" : "M");
  const inferredPlural = number === "pl" ? lemma : lemma.endsWith("s") ? lemma : `${lemma}s`;

  return AutoTagOutputSchema.parse({
    category,
    lemma,
    gloss: `(auto-tagged ${category}: ${lemma})`,
    gender: category === "noun" ? inferredGender : null,
    number: category === "noun" ? number : null,
    elision,
    plural_form: category === "noun" ? inferredPlural : null,
    valency: [],
    aux_intransitive: null,
    aux_transitive: null,
    past_participle: null,
    prepositions: [],
    semantic_tags: category === "noun" ? ["#portable_object"] : [],
    required_object_tags: [],
    required_location_tags: [],
    countability: category === "noun" ? "countable" : null,
    partitive_ok: category === "noun" ? false : null,
    forbids_partitive_object: null,
  });
}

export async function autoTagVocabulary(params: {
  rawWord: string;
  categoryHint?: string;
}): Promise<{ data: AutoTagOutput; provider: "gemini" | "fallback" }> {
  if (!isGeminiConfigured()) {
    return {
      data: fallbackAutoTag(params.rawWord, params.categoryHint),
      provider: "fallback",
    };
  }

  try {
    const prompt = `Analyze this French lexicon entry and return structured grammatical metadata:
Raw input: "${params.rawWord}"${params.categoryHint ? `\nUser category hint: ${params.categoryHint}` : ""}`;

    const data = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt,
      responseSchema: AUTO_TAG_RESPONSE_SCHEMA,
      zodSchema: AutoTagOutputSchema,
      temperature: 0.1,
    });
    return { data, provider: "gemini" };
  } catch (err) {
    console.error("[autoTagVocabulary] Gemini error, using fallback:", err);
    return {
      data: fallbackAutoTag(params.rawWord, params.categoryHint),
      provider: "fallback",
    };
  }
}
