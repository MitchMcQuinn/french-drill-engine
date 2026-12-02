import { Type, type Schema } from "@google/genai";
import {
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCompoundTense,
  isFuturProche,
} from "@/lib/engine/constraints";
import { conjugateSimpleTense } from "@/lib/llm/french-conjugation";
import { generateStructuredJson, isGeminiConfigured } from "@/lib/llm/client";
import {
  VerbConjugationTableSchema,
  type RollResult,
  type VerbConjugationTable,
} from "@/lib/types";

export type VerbGroupCode = "1" | "2" | "3";

export interface VerbGroupInfo {
  group: VerbGroupCode;
  group_label: string;
  irregular: boolean;
  irregular_note: string;
}

interface ParadigmPerson {
  pronoun: string;
  person: 1 | 2 | 3;
  number: "sg" | "pl";
}

const INDICATIVE_PERSONS: ParadigmPerson[] = [
  { pronoun: "je", person: 1, number: "sg" },
  { pronoun: "tu", person: 2, number: "sg" },
  { pronoun: "il/elle/on", person: 3, number: "sg" },
  { pronoun: "nous", person: 1, number: "pl" },
  { pronoun: "vous", person: 2, number: "pl" },
  { pronoun: "ils/elles", person: 3, number: "pl" },
];

const IMPERATIVE_ABSENT = "—";

function isImperativePerson(person: 1 | 2 | 3, number: "sg" | "pl"): boolean {
  return (
    (person === 2 && number === "sg") ||
    (person === 1 && number === "pl") ||
    (person === 2 && number === "pl")
  );
}

/** -ir verbs that are 3e groupe (not the -issant / finir type). */
const THIRD_GROUP_IR = new Set([
  "partir",
  "sortir",
  "dormir",
  "sentir",
  "mentir",
  "servir",
  "venir",
  "devenir",
  "revenir",
  "parvenir",
  "prévenir",
  "tenir",
  "appartenir",
  "obtenir",
  "retenir",
  "soutenir",
  "maintenir",
  "ouvrir",
  "couvrir",
  "découvrir",
  "offrir",
  "souffrir",
  "cueillir",
  "accueillir",
  "fuir",
  "mourir",
  "vêtir",
  "souvenir",
  "courir",
  "acquérir",
  "conquérir",
  "bouillir",
  "faillir",
  "haïr",
  "assaillir",
  "tressaillir",
]);

const STEM_CHANGING_ER = new Set([
  "acheter",
  "appeler",
  "jeter",
  "lever",
  "amener",
  "emmener",
  "mener",
  "peser",
  "semer",
  "envoyer",
  "payer",
  "essayer",
  "nettoyer",
  "employer",
  "préférer",
  "espérer",
  "céder",
  "répéter",
]);

const GEMINI_TABLE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    infinitive: { type: Type.STRING },
    tense_mood_label: { type: Type.STRING },
    group: { type: Type.STRING, enum: ["1", "2", "3"] },
    group_label: { type: Type.STRING },
    irregular: { type: Type.BOOLEAN },
    irregular_note: { type: Type.STRING },
    notes: { type: Type.STRING },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pronoun: { type: Type.STRING },
          form: { type: Type.STRING },
        },
        required: ["pronoun", "form"],
      },
    },
  },
  required: ["infinitive", "tense_mood_label", "group", "group_label", "irregular", "rows"],
};

const SYSTEM_INSTRUCTION = `You are a French conjugation reference. Return ONLY the JSON table for this one verb in this one tense/mood.

Rules:
- rows: the full paradigm. Always 6 rows in this order: je, tu, il/elle/on, nous, vous, ils/elles. Impératif: tu / nous / vous have command forms; je, il/elle/on, and ils/elles must be "—". Infinitif passé: one row, pronoun "infinitif".
- form is the conjugated verb phrase only (no complement). Elide je → j' before a vowel or h muet (j'ai, j'étais, j'envoie).
- Passé composé: present of the required auxiliary + past participle (je suis descendu(e), j'ai acheté).
- Plus-que-parfait: imparfait of the required auxiliary + past participle.
- Futur proche: present of aller + infinitive (je vais descendre).
- Infinitif passé: avoir/être + past participle (or s'être + participle if reflexive).
- Reflexive: include the reflexive clitic (je me souviens, je me suis souvenu(e)).
- group: "1" = 1er groupe (-er, except aller), "2" = 2e groupe (-ir / -issant, finir type), "3" = 3e groupe (être, avoir, aller, -re, irregular -ir, -oir).
- irregular: true for être, avoir, aller, 3e groupe, and stem-changing 1er groupe (acheter, envoyer). Regular 1er/2e groupe: false.
- group_label: "1er groupe (-er)", "2e groupe (-ir)", or "3e groupe".
- irregular_note: short French label such as "irrégulier", "radical variable", or "" if regular.
- notes: optional agreement or stem tip in one short French sentence. Empty string if nothing extra.
- Do not invent extra tenses. Do not include English.`;

export function lexicalInfinitive(lemma: string): string {
  return lemma.replace(/^(se\s+|s')/i, "").split(" ")[0]?.toLowerCase() ?? lemma.toLowerCase();
}

export function isReflexiveLemma(lemma: string): boolean {
  return /^(se\s+|s')/i.test(lemma.trim());
}

export function classifyFrenchVerb(lemma: string): VerbGroupInfo {
  const clean = lexicalInfinitive(lemma);
  if (clean === "être" || clean === "avoir" || clean === "aller") {
    return {
      group: "3",
      group_label: "3e groupe",
      irregular: true,
      irregular_note: "irrégulier",
    };
  }
  if (clean.endsWith("er")) {
    const stemChanging = STEM_CHANGING_ER.has(clean);
    return {
      group: "1",
      group_label: "1er groupe (-er)",
      irregular: stemChanging,
      irregular_note: stemChanging ? "radical variable" : "",
    };
  }
  if (clean.endsWith("ir") && !THIRD_GROUP_IR.has(clean)) {
    return {
      group: "2",
      group_label: "2e groupe (-ir)",
      irregular: false,
      irregular_note: "",
    };
  }
  return {
    group: "3",
    group_label: "3e groupe",
    irregular: true,
    irregular_note: "irrégulier",
  };
}

function startsWithVowelOrH(form: string): boolean {
  return /^[aeiouyàâäéèêëïîôùûühœ]/i.test(form.replace(/^(me|m'|te|t'|se|s'|nous|vous)\s+/i, ""));
}

function displayPronoun(pronoun: string, form: string): string {
  if (pronoun !== "je") return pronoun;
  const first = form.replace(/^(me|m'|te|t'|se|s'|nous|vous)\s+/i, "");
  return startsWithVowelOrH(first) ? "j'" : "je";
}

function reflexiveClitic(person: 1 | 2 | 3, number: "sg" | "pl", nextWord: string): string {
  if (person === 1 && number === "sg") return startsWithVowelOrH(nextWord) ? "m'" : "me";
  if (person === 2 && number === "sg") return startsWithVowelOrH(nextWord) ? "t'" : "te";
  if (person === 1 && number === "pl") return "nous";
  if (person === 2 && number === "pl") return "vous";
  return startsWithVowelOrH(nextWord) ? "s'" : "se";
}

function joinClitic(clitic: string, verb: string): string {
  if (clitic.endsWith("'")) return `${clitic}${verb}`;
  return `${clitic} ${verb}`;
}

function withReflexive(lemma: string, person: 1 | 2 | 3, number: "sg" | "pl", verbPhrase: string): string {
  if (!isReflexiveLemma(lemma)) return verbPhrase;
  const tokens = verbPhrase.split(/\s+/);
  const first = tokens[0] ?? verbPhrase;
  const clitic = reflexiveClitic(person, number, first);
  return `${joinClitic(clitic, first)}${tokens.length > 1 ? ` ${tokens.slice(1).join(" ")}` : ""}`;
}

function participleSurface(roll: RollResult): string {
  return getVerbMeta(roll.verb).past_participle?.trim() || lexicalInfinitive(roll.verb.lemma);
}

function auxiliaryInfinitive(roll: RollResult): "être" | "avoir" {
  return roll.locked_auxiliary === "avoir" ? "avoir" : "être";
}

function compoundForm(
  roll: RollResult,
  auxTense: "indicatif_present" | "imparfait",
  person: 1 | 2 | 3,
  number: "sg" | "pl"
): string {
  const aux = conjugateSimpleTense(auxiliaryInfinitive(roll), auxTense, person, number);
  const pp = participleSurface(roll);
  const agreed =
    auxiliaryInfinitive(roll) === "être" && !/[eéèê]$/i.test(pp) ? `${pp}(e)` : pp;
  return `${aux} ${agreed}`;
}

function personsForTense(tenseCode: string): ParadigmPerson[] {
  if (tenseCode === "infinitif_passe") return [];
  return INDICATIVE_PERSONS;
}

function rowMatchesSubject(row: ParadigmPerson, roll: RollResult): boolean {
  const subject = getSubjectMeta(roll.subject);
  return row.person === subject.person && row.number === subject.number;
}

function fallbackNotes(roll: RollResult, tenseCode: string): string {
  if (tenseCode === "imperatif_present") {
    return "L'impératif n'existe qu'à tu, nous et vous.";
  }
  if (isFuturProche(tenseCode)) {
    return "Aller au présent + infinitif.";
  }
  if (tenseCode === "infinitif_passe") {
    return `Infinitif passé : ${auxiliaryInfinitive(roll)} + participe passé.`;
  }
  if (isCompoundTense(tenseCode) && auxiliaryInfinitive(roll) === "être") {
    return "Le participe passé s'accorde avec le sujet (ajoutez e / es au féminin / pluriel).";
  }
  return "";
}

export function buildFallbackVerbReferenceTable(roll: RollResult): VerbConjugationTable {
  const lemma = roll.verb.lemma;
  const tenseCode = getTenseCode(roll.tense_mood);
  const group = classifyFrenchVerb(lemma);
  const notes = fallbackNotes(roll, tenseCode);

  if (tenseCode === "infinitif_passe") {
    const aux = auxiliaryInfinitive(roll);
    const pp = participleSurface(roll);
    const form = isReflexiveLemma(lemma) ? `s'être ${pp}` : `${aux} ${pp}`;
    return VerbConjugationTableSchema.parse({
      infinitive: lemma,
      tense_mood_label: roll.tense_mood.lemma,
      tense_mood_code: tenseCode,
      ...group,
      notes,
      rows: [{ pronoun: "infinitif", form, highlight: true }],
    });
  }

  const rows = personsForTense(tenseCode).map((slot) => {
    let form: string;
    if (isFuturProche(tenseCode)) {
      const aller = conjugateSimpleTense("aller", "indicatif_present", slot.person, slot.number);
      const inf = lexicalInfinitive(lemma);
      form = isReflexiveLemma(lemma)
        ? `${aller} ${joinClitic(reflexiveClitic(slot.person, slot.number, inf), inf)}`
        : `${aller} ${inf}`;
    } else if (tenseCode === "plus_que_parfait") {
      form = withReflexive(lemma, slot.person, slot.number, compoundForm(roll, "imparfait", slot.person, slot.number));
    } else if (isCompoundTense(tenseCode)) {
      form = withReflexive(
        lemma,
        slot.person,
        slot.number,
        compoundForm(roll, "indicatif_present", slot.person, slot.number)
      );
    } else if (tenseCode === "imperatif_present" && !isImperativePerson(slot.person, slot.number)) {
      form = IMPERATIVE_ABSENT;
    } else {
      form = withReflexive(
        lemma,
        slot.person,
        slot.number,
        conjugateSimpleTense(lexicalInfinitive(lemma), tenseCode, slot.person, slot.number)
      );
    }
    return {
      pronoun: displayPronoun(slot.pronoun, form),
      form,
      highlight: rowMatchesSubject(slot, roll),
    };
  });

  return VerbConjugationTableSchema.parse({
    infinitive: lemma,
    tense_mood_label: roll.tense_mood.lemma,
    tense_mood_code: tenseCode,
    ...group,
    notes,
    rows,
  });
}

function highlightRows(table: VerbConjugationTable, roll: RollResult): VerbConjugationTable {
  const tenseCode = getTenseCode(roll.tense_mood);
  if (tenseCode === "infinitif_passe") {
    return {
      ...table,
      rows: table.rows.map((row, idx) => ({ ...row, highlight: idx === 0 })),
    };
  }
  const slots = personsForTense(tenseCode);
  const subject = getSubjectMeta(roll.subject);
  return {
    ...table,
    rows: table.rows.map((row, idx) => {
      if (row.form === IMPERATIVE_ABSENT) return { ...row, highlight: false };
      const slot = slots[idx];
      const bySlot = slot ? slot.person === subject.person && slot.number === subject.number : false;
      const text = `${row.pronoun} ${row.form}`.toLowerCase();
      const byPronoun =
        (subject.person === 1 && subject.number === "sg" && /\bj['’e]/.test(text)) ||
        (subject.person === 2 && subject.number === "sg" && /\btu\b/.test(text)) ||
        (subject.person === 3 && subject.number === "sg" && /\b(il|elle|on)\b/.test(text)) ||
        (subject.person === 1 && subject.number === "pl" && /\bnous\b/.test(text)) ||
        (subject.person === 2 && subject.number === "pl" && /\bvous\b/.test(text)) ||
        (subject.person === 3 && subject.number === "pl" && /\b(ils|elles)\b/.test(text));
      return { ...row, highlight: bySlot || byPronoun };
    }),
  };
}

function isAbsentForm(form: string | undefined): boolean {
  const trimmed = form?.trim() ?? "";
  return trimmed === "" || trimmed === IMPERATIVE_ABSENT || trimmed === "–" || trimmed === "-";
}

function modelFormForImperativeSlot(
  existing: VerbConjugationTable["rows"],
  slot: ParadigmPerson,
  slotIndex: number
): string | undefined {
  const byPronoun = existing.find((row) => {
    const text = row.pronoun.toLowerCase();
    if (slot.person === 2 && slot.number === "sg") return /\btu\b/.test(text);
    if (slot.person === 1 && slot.number === "pl") return /\bnous\b/.test(text);
    if (slot.person === 2 && slot.number === "pl") return /\bvous\b/.test(text);
    return false;
  });
  if (byPronoun && !isAbsentForm(byPronoun.form)) return byPronoun.form.trim();

  if (existing.length === 6) {
    const byIndex = existing[slotIndex];
    if (byIndex && !isAbsentForm(byIndex.form)) return byIndex.form.trim();
  }

  if (existing.length === 3) {
    const threeIndex =
      slot.person === 2 && slot.number === "sg"
        ? 0
        : slot.person === 1 && slot.number === "pl"
          ? 1
          : slot.person === 2 && slot.number === "pl"
            ? 2
            : -1;
    if (threeIndex >= 0) {
      const byIndex = existing[threeIndex];
      if (byIndex && !isAbsentForm(byIndex.form)) return byIndex.form.trim();
    }
  }

  return undefined;
}

function expandImperativeRows(table: VerbConjugationTable, roll: RollResult): VerbConjugationTable {
  if (table.tense_mood_code !== "imperatif_present") return table;
  const fallbackRows = buildFallbackVerbReferenceTable(roll).rows;
  const existing = table.rows;
  const rows = INDICATIVE_PERSONS.map((slot, idx) => {
    if (!isImperativePerson(slot.person, slot.number)) {
      return { pronoun: slot.pronoun, form: IMPERATIVE_ABSENT, highlight: false };
    }
    const fromModel = modelFormForImperativeSlot(existing, slot, idx);
    const fromFallback = fallbackRows[idx]?.form;
    const form =
      fromModel ??
      (fromFallback && !isAbsentForm(fromFallback) ? fromFallback : IMPERATIVE_ABSENT);
    return { pronoun: slot.pronoun, form, highlight: false };
  });
  return { ...table, rows };
}

/** Pin group/tense locally and fill blank impératif cells Gemini sometimes leaves as "—". */
export function pinLocalFacts(table: VerbConjugationTable, roll: RollResult): VerbConjugationTable {
  const group = classifyFrenchVerb(roll.verb.lemma);
  const tenseCode = getTenseCode(roll.tense_mood);
  const notes =
    tenseCode === "imperatif_present" ? fallbackNotes(roll, tenseCode) : (table.notes ?? "");
  return highlightRows(
    expandImperativeRows(
      {
        ...table,
        infinitive: roll.verb.lemma,
        tense_mood_label: roll.tense_mood.lemma,
        tense_mood_code: tenseCode,
        group: group.group,
        group_label: group.group_label,
        irregular: group.irregular,
        irregular_note: group.irregular_note,
        notes,
      },
      roll
    ),
    roll
  );
}

const GeminiTableParseSchema = VerbConjugationTableSchema.omit({ tense_mood_code: true }).extend({
  tense_mood_code: VerbConjugationTableSchema.shape.tense_mood_code.optional(),
  irregular_note: VerbConjugationTableSchema.shape.irregular_note.optional(),
  notes: VerbConjugationTableSchema.shape.notes.optional(),
});

async function generateWithGemini(roll: RollResult): Promise<VerbConjugationTable | null> {
  if (!isGeminiConfigured()) return null;
  const tenseCode = getTenseCode(roll.tense_mood);
  const subject = getSubjectMeta(roll.subject);
  try {
    const raw = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: JSON.stringify(
        {
          infinitive: roll.verb.lemma,
          tense_mood: roll.tense_mood.lemma,
          tense_mood_code: tenseCode,
          locked_auxiliary: roll.locked_auxiliary,
          past_participle: getVerbMeta(roll.verb).past_participle ?? null,
          reflexive: isReflexiveLemma(roll.verb.lemma),
          highlight_person: subject.person,
          highlight_number: subject.number,
        },
        null,
        2
      ),
      responseSchema: GEMINI_TABLE_SCHEMA,
      zodSchema: GeminiTableParseSchema,
      temperature: 0.1,
    });
    if (!raw.rows.length) return null;
    return pinLocalFacts(
      VerbConjugationTableSchema.parse({
        ...raw,
        tense_mood_code: tenseCode,
        irregular_note: raw.irregular_note ?? "",
        notes: raw.notes ?? "",
      }),
      roll
    );
  } catch (err) {
    console.warn("[verb-reference-table] Gemini table failed, using fallback", err);
    return null;
  }
}

export async function generateVerbReferenceTable(
  roll: RollResult
): Promise<VerbConjugationTable> {
  const generated = await generateWithGemini(roll);
  if (generated) return generated;
  return buildFallbackVerbReferenceTable(roll);
}
