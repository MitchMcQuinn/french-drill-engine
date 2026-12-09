import { Type, type Schema } from "@google/genai";
import {
  PromptRenderOutputSchema,
  type PromptRenderOutput,
  type RollResult,
} from "@/lib/types";
import {
  getClauseCode,
  getFrameCode,
  getNounMeta,
  getSubjectMeta,
  getTenseCode,
  getVerbMeta,
  isCompoundTense,
  isFuturProche,
  isIndicatifPresent,
  frameRequiresLine2,
  isPronounRewriteDirectObjectFrame,
  isIndirectObjectFrame,
} from "@/lib/engine/constraints";
import { conjugateSimpleTense } from "./french-conjugation";
import { generateStructuredJson, isGeminiConfigured } from "./client";
import {
  adverbGoesBetweenAuxAndParticiple,
  adverbSlots,
  getAdverbPosition,
} from "./adverb-position";
import {
  line1ClozeBlankPattern,
  line1InfinitiveSurface,
  line1ParticipleSurface,
  line1PresentVerbSurface,
} from "./cloze-verb-blanks";
import { applyNaturalnessCheck } from "./naturalness-filter";
import { INDEFINITE_COD_CUE, ensureIndefiniteCodCue } from "@/lib/llm/indefinite-cod-cue";
import { ensureLine2InstructionMatchesGrade } from "@/lib/llm/line2-instruction";
import { softenContextHint } from "@/lib/practice-hint";
import { ensureRequiredComplementVisible } from "./visible-complement";
import {
  formatImperativePersonCue,
  imperativePersonCue,
} from "./visible-imperative-person";
import { subjectGenderCue, subjectPromptSurface } from "./visible-subject-gender";
import { allowsPartitiveDirectObject } from "@/lib/engine/naturalness";

const PROMPT_RENDER_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    target_verb_display: { type: Type.STRING },
    line1_prompt: { type: Type.STRING },
    line2_instruction: { type: Type.STRING },
    context_hint: { type: Type.STRING },
    expected_line1_canonical: { type: Type.STRING },
    expected_line2_canonical: { type: Type.STRING },
  },
  required: [
    "target_verb_display",
    "line1_prompt",
    "line2_instruction",
    "expected_line1_canonical",
    "expected_line2_canonical",
  ],
};

const SYSTEM_INSTRUCTION = `You are a master French linguistics tutor rendering an intermediate-to-advanced syntax & conjugation drill from a deterministic 6-stage grammatical roll specification.

Your output must strictly obey every constraint in the rolled JSON specification:
0. Clause polarity is mandatory and must match clause_form.code. Declarative = affirmative: NEVER insert ne / n' / pas. Negative = the cloze AND both canonicals MUST wrap the verb with ne … pas (e.g. "Vous ne ______ pas ______ à l'hôtel."). Do not render a negative cloze for a declarative roll, and do not omit ne … pas for a negative roll.
1. target_verb_display: Clear header with the infinitive, target tense/mood, and clause form (e.g. "arriver — Passé composé • Négative" or "arriver — Passé composé • Déclarative").
2. line1_prompt: A natural, idiomatic French fill-in-the-blank sentence. Blank conjugated verb material according to line1_cloze_blanks.pattern — one pattern per mechanic, never mixed. aux_and_participle: blank BOTH the auxiliary AND the past participle; do not print a conjugated auxiliary (a, ont, sont, n'a, n'ont, est…) or the participle (sorti, descendues…). Negative: "ne ______ pas ______" (e.g. "Les étudiants ne ______ pas ______ le dictionnaire."). NEVER write "n'a ______ pas ______" or "n'ont ______ pas ______" — that pre-fills the auxiliary and leaves a blank with nothing to put in it. aux_only: blank ONLY the auxiliary; keep the agreed Line 1 participle visible. Negative: "ne ______ pas sorti" (one blank). Never also blank the participle, and never pre-fill n'a. conjugated_verb: blank the conjugated present or imperative verb; do not print descend, parle, sort, arrive, restez, reste…. Negative: "ne ______ pas" (one blank). NEVER pre-fill the conjugated form. Impératif: begin with the rolled person in parentheses, then the blank — "(vous) ______ prudemment dans la bibliothèque !" or "(nous) ______ l'ordinateur à la maison !", never "Restez prudemment dans la bibliothèque !" and never a bare "______ l'ordinateur à la maison !" with no person cue. If modifier_adverb.cloze_placement is between_the_blanks_between_aux_and_pp, print that adverb BETWEEN the two blanks. If it is after_pas_or_aux_blank_before_visible_participle, print it after pas / after the aux blank and BEFORE the visible participle ("ne ______ pas immédiatement sorti"). Never print that adverb after the object. The rolled complement_phrase MUST appear verbatim as visible words in line1_prompt — never blank it, never omit it, never leave it only in expected_line1_canonical, never change its article. For labile-transitive / standard-transitive frames this is the direct object NP (e.g. "sa valise", "un dictionnaire", "le dictionnaire", "de cartons" after negation). You MAY add a locative PP for naturalness (e.g. "de la bibliothèque"), but the object NP must still be visible and keep its rolled article. Declarative example: "Les étudiants ______ le dictionnaire de la bibliothèque." Negative example (ONLY when clause_form.code is negative): "Les étudiants ne ______ pas ______ le dictionnaire de la bibliothèque." "… du dictionnaire de la bibliothèque" is FORBIDDEN when the rolled object is le/un dictionnaire. Countable CODs never take partitive du/de la (that reads as a locative source: "come down from the dictionary"). Attested: descendre un/le dictionnaire; never descendre du dictionnaire as a direct object. After ne … pas, indefinite/partitive des/du/de la already appear in complement_phrase as de/d' ("de cartons", not "des cartons"). Never restore des under pas. If subject.gender_must_be_visible_in_line1_prompt is true, the cloze MUST mark the rolled gender/number on that pronoun (e.g. "Vous [F/pl] ne ______ pas ______ à l'hôtel.") so a novice does not need Grammar Breakdown to know the participle is feminine plural. Alternatively use a named NP that already encodes that gender/number (Claire et Sophie, Les voyageuses). Never copy [F/pl] into expected_line1_canonical or expected_line2_canonical.
3. line2_instruction: French only (never mix with English Rewrite / Rewite). Start with Réécrivez. Tell the learner every transformation the canonical Line 2 actually grades: if Line 1 has a named NP subject (Marie, Les voyageuses) and expected_line2_canonical uses the subject pronoun (Elle, Elles), the instruction MUST say to replace the subject with the matching pronoun (le sujet par le pronom correspondant) — do not name elle/il/ils/elles as the answer. Also replace the complement / prepositional phrase; name it (e.g. « de l'escalier », « sa valise ») but NEVER print this drill's target clitic (en, y, le, la, les) as the answer. When determiner_mode is indefinite on a transitive frame, name the complement (e.g. « une clé ») but do NOT print "indefinite un/une → en", "use en", or "not le/la" — that is the solution. Do not call that NP a prepositional object. Apply the rolled clause_form only — do not add negation, interrogation, or imperative unless that is the rolled code.
4. context_hint: A 1-line subtle grammatical cue that names the mechanic without printing this drill's target clitic or auxiliary as the answer. Fine: "partitive → quantity pronoun", "de + place → source locative pronoun", "Watch auxiliary eviction on labile-transitive descendre." Never write en, y, or être. Never write "the clitic en/y/le/la/les", never list target_clitics, never say "use en".
5. expected_line1_canonical: The exact natural French canonical completion of Line 1 (full sentence). It must complete the SAME sentence as line1_prompt (same complement NP, same locatives). Do not introduce an object in the canonical that was hidden from the cloze.
6. expected_line2_canonical: The exact natural French canonical Line 2 transformation with correct clitic ordering, elision, auxiliary selection, and past participle agreement.

Double-check French grammar meticulously:
- Natural collocations: keep the rolled article and locative prep. "descendre le/un dictionnaire" (take a dictionary down) is fine; "descendre du dictionnaire" as a COD is not. Partitive du/de la is only for mass/food CODs (acheter du fromage) or intransitive source PPs (descendre de l'escalier — auxiliary être). Use "arriver à l'hôtel" (not dans l'hôtel). Use "descendre les marches / l'escalier" or "descendre de l'escalier", never "dans les marches". Countable trash cans / boxes as COD are definite: "descendre les poubelles", not "des poubelles". Negative clauses take the article of negation: "n'a pas sorti de cartons", "n'a pas acheté de fromage" — never "des cartons" / "du fromage" under pas.
- Line 2 clitics follow the rolled determiner: definite object → le/la/l'/les; un/une/du/des → en. Do not force "en" onto "le dictionnaire". Countable indefinite un/une is still a COD (not a prepositional object); Line 2 uses en and MAY keep the numeral ("Tu en as descendu une"). Never write "Tu l'as descendue" as the canonical for une clé.
- Labile-Transitive (e.g. descendre les valises): uses AVOIR! Participle agrees ONLY when COD precedes avoir (e.g. "Elle les a descendues"), NOT with "en" ("Elle en a descendu").
- Labile-Intransitive (e.g. descendre de l'escalier): uses ÊTRE! Participle agrees with subject ("Elle est descendue de l'escalier" -> "Elle en est descendue").
- Reflexive + Preposition: uses ÊTRE! "se rendre compte" has an invariable participle ("Elles s'en sont rendu compte"). "se souvenir de" agrees with subject ("Elles s'en sont souvenues").
- Infinitif passé: frame with "Après _______ ..." (e.g. "Après avoir descendu les valises, elle est partie." -> "Après les avoir descendues, elle est partie.").
- Indicatif présent (présent de l'indicatif): conjugate the verb in the present ("elle descend", "je parle"). NEVER passé composé ("elle a descendu" / "elle est descendue"), NEVER futur proche ("elle va descendre"), NEVER imparfait ("elle descendait"), NEVER futur simple ("elle descendra"). Negation wraps the conjugated verb ("elle ne descend pas", "nous n'arrivons pas"). Line 2 object pronouns sit immediately before the conjugated verb ("elle la descend", "elle en descend"), not after it. When line1_cloze_blanks.pattern is conjugated_verb, blank the conjugated present form. Negative: "ne ______ pas" (one blank). NEVER pre-fill descend/parle/sort/arrive.
- Futur proche: present of aller + infinitive ("je vais parler", "elle va descendre"). NEVER futur simple ("elle descendra") and NEVER a compound past for this tense. Negation wraps aller ("elle ne va pas descendre", "nous n'allons pas descendre"). Line 2 object pronouns sit immediately before the infinitive ("elle va les descendre", "elle va en descendre", "elles vont s'en souvenir"), not before aller. When line1_cloze_blanks.pattern is aller_and_infinitive, blank BOTH the aller form AND the infinitive. Negative: "ne ______ pas ______". NEVER pre-fill va/vais/vont/allons.
- Imperative: use tu/nous/vous without writing that pronoun as a subject in the canonical. Hyphenated post-verbal clitics in affirmative ("Descends-les !", "Souviens-t'en !"). When line1_cloze_blanks.pattern is conjugated_verb, blank the conjugated command in line1_prompt. NEVER print Restez / Reste / Restons / Descends / Rentrons in the cloze. The cloze MUST begin with the rolled person in parentheses so the learner knows which command form to write: "(tu) ______ … !", "(nous) ______ l'ordinateur à la maison !", or "(vous) ______ prudemment dans la bibliothèque !". Never copy (tu)/(nous)/(vous) into expected_line1_canonical or expected_line2_canonical — those stay "Rentrons l'ordinateur à la maison !" / "Restez prudemment dans la bibliothèque !".
- Passive: promote the complement noun to subject with passive être + participle agreement.
- Short adverbs with position between_aux_and_pp (déjà, toujours, immédiatement) MUST sit between the auxiliary and the past participle in compound tenses. When both are blanked, put the adverb BETWEEN the cloze blanks: "Les étudiants ______ immédiatement ______ les cartons." / "Julien ne ______ pas immédiatement ______ de cartons." When aux_only, put it before the visible participle: "Julien ne ______ pas immédiatement sorti de cartons." Canonicals: "ont immédiatement monté", "n'a pas immédiatement sorti". "… les cartons immédiatement" is FORBIDDEN when that is the graded placement. Sentence-edge adverbs (hier soir) stay at the edge. after_verb adverbs (vite, prudemment) stay after the verb phrase.
- Standard Indirect (téléphoner / parler / écrire / répondre / ressembler + à + person): Line 1 keeps the rolled complement_phrase verbatim (à Marie, au professeur, aux étudiants). Line 2 replaces that PP with lui (singular) or leur (plural) — NEVER le/la/les (those are COD) and NEVER y (that is à + place). The COI does not trigger past participle agreement: "Elle lui a téléphoné", not "téléphonée". Clitic sits before the conjugated verb (présent), the auxiliary (passé composé), or the infinitive (futur proche). Imperative: "Téléphone-lui !"
- Core conjugation frames (core_etre, core_avoir, core_aux_etre, core_aux_avoir) are Line-1-only drills. Keep the complement in the sentence. Do NOT pronominalize. expected_line2_canonical MUST equal expected_line1_canonical. line2_instruction may be empty. Examples: "Marie est à la gare.", "Marie a une clé.", "Les voyageuses sont descendues de l'escalier.", "Marie a acheté une clé." Passé composé of être itself uses avoir: "Marie a été à la gare."`;

// =========================================================================
// Deterministic French Fallback Renderer (for zero-key / offline demo mode)
// =========================================================================
function agreeParticiple(
  basePp: string,
  gender: "M" | "F",
  number: "sg" | "pl",
  invariable = false
): string {
  if (invariable) return basePp;
  let result = basePp;
  if (gender === "F") result += "e";
  if (number === "pl" && !result.endsWith("s")) result += "s";
  return result;
}

function conjugateAux(
  aux: "être" | "avoir",
  tenseCode: string,
  person: 1 | 2 | 3,
  number: "sg" | "pl"
): string {
  const key = `${person}_${number}`;
  if (tenseCode === "infinitif_passe") {
    return aux;
  }
  if (tenseCode === "plus_que_parfait") {
    const etreImp: Record<string, string> = {
      "1_sg": "étais",
      "2_sg": "étais",
      "3_sg": "était",
      "1_pl": "étions",
      "2_pl": "étiez",
      "3_pl": "étaient",
    };
    const avoirImp: Record<string, string> = {
      "1_sg": "avais",
      "2_sg": "avais",
      "3_sg": "avait",
      "1_pl": "avions",
      "2_pl": "aviez",
      "3_pl": "avaient",
    };
    return aux === "être" ? etreImp[key] ?? "était" : avoirImp[key] ?? "avait";
  }
  // passé composé (present auxiliary)
  const etrePres: Record<string, string> = {
    "1_sg": "suis",
    "2_sg": "es",
    "3_sg": "est",
    "1_pl": "sommes",
    "2_pl": "êtes",
    "3_pl": "sont",
  };
  const avoirPres: Record<string, string> = {
    "1_sg": "ai",
    "2_sg": "as",
    "3_sg": "a",
    "1_pl": "avons",
    "2_pl": "avez",
    "3_pl": "ont",
  };
  return aux === "être" ? etrePres[key] ?? "est" : avoirPres[key] ?? "a";
}

function conjugateAllerPresent(person: 1 | 2 | 3, number: "sg" | "pl"): string {
  const forms: Record<string, string> = {
    "1_sg": "vais",
    "2_sg": "vas",
    "3_sg": "va",
    "1_pl": "allons",
    "2_pl": "allez",
    "3_pl": "vont",
  };
  return forms[`${person}_${number}`] ?? "va";
}

function reflexivePronoun(person: 1 | 2 | 3, number: "sg" | "pl", elide: boolean): string {
  if (person === 1 && number === "sg") return elide ? "m'" : "me ";
  if (person === 2 && number === "sg") return elide ? "t'" : "te ";
  if (person === 1 && number === "pl") return "nous ";
  if (person === 2 && number === "pl") return "vous ";
  return elide ? "s'" : "se ";
}

function startsWithVowel(word: string): boolean {
  return /^[aeiouyhàâéèêëîïôùûœ]/i.test(word);
}

/** Est-ce que + il/elle/on → Est-ce qu'il. */
export function estCeQuePrefix(subject: string): string {
  return startsWithVowel(subject.trim()) ? "Est-ce qu'" : "Est-ce que ";
}

/** Je + ai/étais → J'ai / J'étais. */
export function joinSubjectToFollowing(subject: string, following: string): string {
  const next = following.replace(/^\s+/, "");
  const bare = subject.replace(/\s*\(impersonnel\)\s*/gi, "").trim();
  if (bare.toLowerCase() === "je" && startsWithVowel(next)) {
    const elided = subject === subject.toLowerCase() ? "j'" : "J'";
    return `${elided}${next}`;
  }
  return `${subject} ${next}`;
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function buildFallbackPrompt(roll: RollResult): PromptRenderOutput {
  const clauseCode = getClauseCode(roll.clause_form);
  const tenseCode = getTenseCode(roll.tense_mood);
  const frameCode = getFrameCode(roll.syntactic_frame);
  const verbMeta = getVerbMeta(roll.verb);
  const subjMeta = getSubjectMeta(roll.subject);
  const nounMeta = roll.complement_noun ? getNounMeta(roll.complement_noun) : null;
  const complement = roll.complement_phrase ?? "";
  const { mid: midAdv, tail: tailAdv } = adverbSlots(roll);
  const basePp = verbMeta.past_participle ?? "fait";
  const isCompound = isCompoundTense(tenseCode);
  const isReflexive = frameCode === "reflexive_preposition";
  const isInvariableReflexive = roll.verb.lemma === "se rendre compte";

  const targetVerbDisplay = `${roll.verb.lemma} — ${roll.tense_mood.lemma} • ${roll.clause_form.lemma}`;
  const subjSurface = roll.subject.lemma.replace(" (impersonnel)", "");
  const subjPronoun = capitalize(subjMeta.pronoun);

  // Build Line 1 Prompt & Canonical
  let line1Prompt = "";
  let canonicalLine1 = "";
  let canonicalLine2 = "";
  let line2Instruction = "";

  if (clauseCode === "imperative") {
    const verbForm = conjugateSimpleTense(
      roll.verb.lemma,
      "imperatif_present",
      subjMeta.person,
      subjMeta.number
    );
    const personCue = subjMeta.pronoun;
    line1Prompt = `(${personCue}) _______ ${complement} !`;

    if (isReflexive) {
      const reflPost =
        subjMeta.person === 2 && subjMeta.number === "sg"
          ? "toi"
          : subjMeta.person === 1
          ? "nous"
          : "vous";
      const clitic = roll.target_clitics[1] ?? "y";
      canonicalLine1 = `${capitalize(verbForm)}-${reflPost} ${complement} !`;
      canonicalLine2 =
        subjMeta.person === 2 && subjMeta.number === "sg"
          ? `${capitalize(verbForm)}-t'${clitic} !`
          : `${capitalize(verbForm)}-${reflPost}-${clitic} !`;
    } else {
      const clitic = roll.target_clitics[0] ?? "le";
      canonicalLine1 = `${capitalize(verbForm)} ${complement} !`;
      canonicalLine2 = `${capitalize(verbForm)}-${clitic} !`;
    }
    line2Instruction = `Transformez avec le(s) pronom(s) clitique(s) à l'impératif (${roll.target_clitics.join(" + ")}).`;
  } else if (tenseCode === "infinitif_passe") {
    const aux = roll.locked_auxiliary;
    const ppLine1 = agreeParticiple(
      basePp,
      subjMeta.gender,
      subjMeta.number,
      aux === "avoir" || isInvariableReflexive
    );
    const refl = isReflexive ? reflexivePronoun(subjMeta.person, subjMeta.number, true) : "";
    const extraTail = roll.verb.lemma === "se rendre compte" ? " compte" : "";
    const auxOnly = line1ClozeBlankPattern(roll) === "aux_only";

    line1Prompt = auxOnly
      ? `Après ______${midAdv} ${ppLine1}${extraTail} ${complement}${tailAdv}, ${subjMeta.pronoun} a souri.`
      : midAdv
        ? `Après ______${midAdv} ______ ${complement}, ${subjMeta.pronoun} a souri.`
        : `Après _______ ${complement}${tailAdv}, ${subjMeta.pronoun} a souri.`;
    canonicalLine1 = `Après ${refl}${aux}${midAdv} ${ppLine1}${extraTail} ${complement}${tailAdv}, ${subjMeta.pronoun} a souri.`;

    // Line 2 with clitic before infinitive auxiliary
    const clitic = roll.target_clitics[roll.target_clitics.length - 1] ?? "le";
    const cliticPrefix =
      (clitic === "le" || clitic === "la") && startsWithVowel(aux) ? "l'" : `${clitic} `;
    const ppLine2 =
      aux === "avoir" &&
      roll.determiner_mode === "definite" &&
      nounMeta &&
      isPronounRewriteDirectObjectFrame(frameCode)
        ? agreeParticiple(basePp, nounMeta.gender, nounMeta.number, false)
        : ppLine1;

    if (isReflexive) {
      const reflShort = reflexivePronoun(subjMeta.person, subjMeta.number, true);
      canonicalLine2 = `Après ${reflShort}${clitic} ${aux}${midAdv} ${ppLine2}${extraTail}${tailAdv}, ${subjMeta.pronoun} a souri.`;
    } else {
      canonicalLine2 = `Après ${cliticPrefix}${aux}${midAdv} ${ppLine2}${tailAdv}, ${subjMeta.pronoun} a souri.`;
    }
    line2Instruction = `Remplacez "${complement}" par le pronom clitique (${roll.target_clitics.join(" + ")}) dans l'infinitif passé.`;
  } else if (clauseCode === "passive" && roll.complement_noun && nounMeta) {
    const passiveSubj = capitalize(complement);
    const auxForm = isFuturProche(tenseCode)
      ? `${conjugateAllerPresent(3, nounMeta.number)} être`
      : isCompound
        ? `${conjugateAux("avoir", tenseCode, 3, nounMeta.number)} été`
        : conjugateAux("être", "passe_compose", 3, nounMeta.number);
    const pp = agreeParticiple(basePp, nounMeta.gender, nounMeta.number, false);
    line1Prompt = `${passiveSubj} _______ par ${subjSurface.toLowerCase()}.`;
    canonicalLine1 = `${passiveSubj} ${auxForm} ${pp} par ${subjSurface.toLowerCase()}.`;
    const subjPron = nounMeta.number === "pl" ? (nounMeta.gender === "F" ? "Elles" : "Ils") : nounMeta.gender === "F" ? "Elle" : "Il";
    canonicalLine2 = `${subjPron} ${auxForm} ${pp} par ${subjSurface.toLowerCase()}.`;
    line2Instruction = `Remplacez le sujet passif par le pronom sujet correspondant (${subjPron.toLowerCase()}).`;
  } else if (isCompound) {
    const aux = roll.locked_auxiliary;
    const auxForm = conjugateAux(aux, tenseCode, subjMeta.person, subjMeta.number);
    const ppLine1 = agreeParticiple(
      basePp,
      subjMeta.gender,
      subjMeta.number,
      aux === "avoir" || isInvariableReflexive
    );
    const extraTail = roll.verb.lemma === "se rendre compte" ? " compte" : "";
    const negPrefix = clauseCode === "negative" ? "n'" : "";
    const negSuffix = clauseCode === "negative" ? " pas" : "";
    const endPunct = clauseCode === "interrogative" ? " ?" : ".";
    const line1Subj = clauseCode === "interrogative" ? subjSurface.toLowerCase() : subjSurface;
    const line2Subj = clauseCode === "interrogative" ? subjMeta.pronoun : subjPronoun;
    const questPrefix = clauseCode === "interrogative" ? estCeQuePrefix(line1Subj) : "";

    const refl1 = isReflexive ? reflexivePronoun(subjMeta.person, subjMeta.number, startsWithVowel(auxForm)) : "";
    const verbChunk1 =
      clauseCode === "negative"
        ? isReflexive
          ? `ne ${refl1}${auxForm} pas${midAdv} ${ppLine1}${extraTail}`
          : `${startsWithVowel(auxForm) ? "n'" : "ne "}${auxForm} pas${midAdv} ${ppLine1}${extraTail}`
        : `${refl1}${auxForm}${midAdv} ${ppLine1}${extraTail}`;

    const auxOnly = line1ClozeBlankPattern(roll) === "aux_only";
    line1Prompt =
      clauseCode === "negative"
        ? auxOnly
          ? `${questPrefix}${line1Subj} ne ______ pas${midAdv} ${ppLine1}${extraTail} ${complement}${tailAdv}${endPunct}`
          : `${questPrefix}${line1Subj} ne ______ pas${midAdv} ______ ${complement}${tailAdv}${endPunct}`
        : auxOnly
          ? `${questPrefix}${line1Subj} ______${midAdv} ${ppLine1}${extraTail} ${complement}${tailAdv}${endPunct}`
          : midAdv
            ? `${questPrefix}${line1Subj} ______${midAdv} ______ ${complement}${tailAdv}${endPunct}`
            : `${questPrefix}${line1Subj} _______ ${complement}${tailAdv}${endPunct}`;
    canonicalLine1 = `${questPrefix}${joinSubjectToFollowing(
      line1Subj,
      `${verbChunk1} ${complement}${tailAdv}${endPunct}`
    )}`;

    // Line 2 with clitics
    const mainClitic = roll.target_clitics[roll.target_clitics.length - 1] ?? "y";
    const ppLine2 =
      aux === "avoir" &&
      roll.determiner_mode === "definite" &&
      nounMeta &&
      isPronounRewriteDirectObjectFrame(frameCode)
        ? agreeParticiple(basePp, nounMeta.gender, nounMeta.number, false)
        : ppLine1;

    let cliticAuxChunk = "";
    if (isReflexive) {
      const reflElided = reflexivePronoun(subjMeta.person, subjMeta.number, true);
      cliticAuxChunk =
        clauseCode === "negative"
          ? `ne ${reflElided}${mainClitic} ${auxForm} pas${midAdv} ${ppLine2}${extraTail}`
          : `${reflElided}${mainClitic} ${auxForm}${midAdv} ${ppLine2}${extraTail}`;
    } else {
      const cliticStr =
        (mainClitic === "le" || mainClitic === "la") && startsWithVowel(auxForm)
          ? "l'"
          : `${mainClitic} `;
      const nePart =
        clauseCode === "negative"
          ? startsWithVowel(cliticStr)
            ? "n'"
            : "ne "
          : "";
      cliticAuxChunk = `${nePart}${cliticStr}${auxForm}${negSuffix}${midAdv} ${ppLine2}`;
    }

    canonicalLine2 = `${questPrefix}${joinSubjectToFollowing(
      line2Subj,
      `${cliticAuxChunk}${tailAdv}${endPunct}`
    )}`;
    line2Instruction = `Remplacez le sujet et "${complement}" par des pronoms (${subjMeta.pronoun} + ${roll.target_clitics.join(" + ")})${negPrefix ? " à la forme négative" : ""}.`;
  } else if (isFuturProche(tenseCode)) {
    const allerForm = conjugateAllerPresent(subjMeta.person, subjMeta.number);
    const inf = line1InfinitiveSurface(roll);
    const extraTail = roll.verb.lemma === "se rendre compte" && !/\bcompte\b/i.test(inf) ? " compte" : "";
    const endPunct = clauseCode === "interrogative" ? " ?" : ".";
    const line1Subj = clauseCode === "interrogative" ? subjSurface.toLowerCase() : subjSurface;
    const line2Subj = clauseCode === "interrogative" ? subjMeta.pronoun : subjPronoun;
    const questPrefix = clauseCode === "interrogative" ? estCeQuePrefix(line1Subj) : "";
    const allerVowel = startsWithVowel(allerForm);
    const negAller = clauseCode === "negative"
      ? `${allerVowel ? "n'" : "ne "}${allerForm} pas`
      : allerForm;

    const refl1 = isReflexive
      ? reflexivePronoun(subjMeta.person, subjMeta.number, startsWithVowel(inf))
      : "";
    const infLine1 = `${refl1}${inf}${extraTail}`.replace(/\s+/g, " ").trim();
    const verbChunk1 =
      clauseCode === "negative" ? `${negAller} ${infLine1}` : `${allerForm} ${infLine1}`;

    line1Prompt =
      clauseCode === "negative"
        ? `${questPrefix}${line1Subj} ne ______ pas ______ ${complement}${tailAdv}${endPunct}`
        : `${questPrefix}${line1Subj} _______ ${complement}${tailAdv}${endPunct}`;
    canonicalLine1 = `${questPrefix}${joinSubjectToFollowing(
      line1Subj,
      `${verbChunk1} ${complement}${tailAdv}${endPunct}`
    )}`;

    const mainClitic = roll.target_clitics[roll.target_clitics.length - 1] ?? "y";
    let infLine2 = "";
    if (isReflexive) {
      const reflElided = reflexivePronoun(subjMeta.person, subjMeta.number, true);
      infLine2 = `${reflElided}${mainClitic} ${inf}${extraTail}`.replace(/\s+/g, " ").trim();
    } else {
      const cliticStr =
        (mainClitic === "le" || mainClitic === "la") && startsWithVowel(inf)
          ? "l'"
          : `${mainClitic} `;
      infLine2 = `${cliticStr}${inf}${extraTail}`.replace(/\s+/g, " ").trim();
    }
    const verbChunk2 =
      clauseCode === "negative" ? `${negAller} ${infLine2}` : `${allerForm} ${infLine2}`;
    canonicalLine2 = `${questPrefix}${joinSubjectToFollowing(
      line2Subj,
      `${verbChunk2}${tailAdv}${endPunct}`
    )}`;
    line2Instruction = `Remplacez le sujet et "${complement}" par des pronoms (${subjMeta.pronoun} + ${roll.target_clitics.join(" + ")}) avant l'infinitif.`;
  } else {
    // Simple tenses (indicatif présent / imparfait)
    const verbForm = conjugateSimpleTense(
      roll.verb.lemma,
      tenseCode,
      subjMeta.person,
      subjMeta.number
    );
    const refl = isReflexive ? reflexivePronoun(subjMeta.person, subjMeta.number, startsWithVowel(verbForm)) : "";
    const endPunct = clauseCode === "interrogative" ? " ?" : ".";
    const line1Subj = clauseCode === "interrogative" ? subjSurface.toLowerCase() : subjSurface;
    const line2Subj = clauseCode === "interrogative" ? subjMeta.pronoun : subjPronoun;
    const questPrefix = clauseCode === "interrogative" ? estCeQuePrefix(line1Subj) : "";

    line1Prompt =
      clauseCode === "negative"
        ? `${questPrefix}${line1Subj} ne ______ pas ${complement}${tailAdv}${endPunct}`
        : `${questPrefix}${line1Subj} _______ ${complement}${tailAdv}${endPunct}`;
    canonicalLine1 =
      clauseCode === "negative"
        ? `${questPrefix}${joinSubjectToFollowing(
            line1Subj,
            `ne ${refl}${verbForm} pas ${complement}${tailAdv}${endPunct}`
          )}`
        : `${questPrefix}${joinSubjectToFollowing(
            line1Subj,
            `${refl}${verbForm} ${complement}${tailAdv}${endPunct}`
          )}`;

    const mainClitic = roll.target_clitics[roll.target_clitics.length - 1] ?? "le";
    const cliticPrefix =
      (mainClitic === "le" || mainClitic === "la") && startsWithVowel(verbForm)
        ? "l'"
        : `${mainClitic} `;
    const verbChunk2 = isReflexive
      ? `${reflexivePronoun(subjMeta.person, subjMeta.number, true)}${mainClitic} ${verbForm}`
      : `${cliticPrefix}${verbForm}`;

    canonicalLine2 =
      clauseCode === "negative"
        ? `${questPrefix}${joinSubjectToFollowing(
            line2Subj,
            `ne ${verbChunk2} pas${tailAdv}${endPunct}`
          )}`
        : `${questPrefix}${joinSubjectToFollowing(line2Subj, `${verbChunk2}${tailAdv}${endPunct}`)}`;

    line2Instruction = isIndicatifPresent(tenseCode)
      ? `Remplacez le sujet et "${complement}" par des pronoms (${subjMeta.pronoun} + ${roll.target_clitics.join(" + ")}) avant le verbe conjugué.`
      : `Remplacez le sujet et "${complement}" par des pronoms (${subjMeta.pronoun} + ${roll.target_clitics.join(" + ")}).`;
  }

  if (!frameRequiresLine2(frameCode)) {
    canonicalLine2 = canonicalLine1;
    line2Instruction = "This drill grades conjugation only.";
  }

  return PromptRenderOutputSchema.parse({
    target_verb_display: targetVerbDisplay,
    line1_prompt: line1Prompt,
    line2_instruction: line2Instruction,
    context_hint: `Auxiliary: ${roll.locked_auxiliary} • Frame: ${roll.syntactic_frame.lemma} • Active mechanics: ${roll.active_mechanics.join(", ") || "core syntax"}`,
    expected_line1_canonical: canonicalLine1,
    expected_line2_canonical: canonicalLine2,
  });
}

export async function renderDrillPrompt(
  roll: RollResult
): Promise<{ data: PromptRenderOutput; provider: "gemini" | "fallback" }> {
  if (!isGeminiConfigured()) {
    return {
      data: withSoftContextHint(
        await applyNaturalnessCheck(ensureRequiredComplementVisible(buildFallbackPrompt(roll), roll), roll),
        roll
      ),
      provider: "fallback",
    };
  }

  try {
    const clauseCode = getClauseCode(roll.clause_form);
    const personCue = imperativePersonCue(roll);
    const compactSpec = {
      clause_form: { id: roll.clause_form.node_id, label: roll.clause_form.lemma, code: roll.clause_form.metadata.code },
      clause_polarity:
        clauseCode === "negative"
          ? "must_use_ne_pas"
          : clauseCode === "declarative"
            ? "affirmative_no_ne_pas"
            : clauseCode,
      tense_mood: { id: roll.tense_mood.node_id, label: roll.tense_mood.lemma, code: roll.tense_mood.metadata.code },
      syntactic_frame: { id: roll.syntactic_frame.node_id, label: roll.syntactic_frame.lemma, code: roll.syntactic_frame.metadata.code },
      verb: { lemma: roll.verb.lemma, metadata: roll.verb.metadata },
      locked_auxiliary: roll.locked_auxiliary,
      locked_preposition: roll.locked_preposition,
      complement_noun: roll.complement_noun ? { lemma: roll.complement_noun.lemma, metadata: roll.complement_noun.metadata } : null,
      determiner_mode: roll.determiner_mode,
      line2_required: frameRequiresLine2(getFrameCode(roll.syntactic_frame)),
      line2_indefinite_cue:
        roll.determiner_mode === "indefinite" &&
        isPronounRewriteDirectObjectFrame(getFrameCode(roll.syntactic_frame))
          ? {
              mapping: INDEFINITE_COD_CUE,
              complement_phrase: roll.complement_phrase,
              note: "This is an indefinite COD, not a prepositional object. Do not print 'indefinite un/une → en' or 'use en' on Line 2. Canonical may keep un/une after en.",
            }
          : null,
      indirect_object_cue: isIndirectObjectFrame(getFrameCode(roll.syntactic_frame))
        ? {
            mapping: "à + person → lui (sg) / leur (pl)",
            complement_phrase: roll.complement_phrase,
            note: "This is an INDIRECT object (COI), not a direct object and not a location. Never use le/la/les or y. Past participle does NOT agree with lui/leur. Do not print lui/leur in line2_instruction.",
          }
        : null,
      complement_phrase: roll.complement_phrase,
      collocation: {
        keep_complement_phrase_verbatim: true,
        partitive_cod_allowed: roll.complement_noun
          ? allowsPartitiveDirectObject(
              roll.verb,
              roll.complement_noun,
              getFrameCode(roll.syntactic_frame)
            )
          : false,
        note:
          "Countable direct objects take un/une or le/la, never du/de la. descendre du dictionnaire is unnatural as a COD. After ne … pas, keep complement_phrase verbatim: des/du/de la have already become de/d' (de cartons, not des cartons).",
      },
      modifier_adverb: roll.modifier_adverb
        ? {
            lemma: roll.modifier_adverb.lemma,
            position: getAdverbPosition(roll.modifier_adverb),
            cloze_placement: adverbGoesBetweenAuxAndParticiple(roll)
              ? line1ClozeBlankPattern(roll) === "aux_only"
                ? "after_pas_or_aux_blank_before_visible_participle"
                : "between_the_blanks_between_aux_and_pp"
              : getAdverbPosition(roll.modifier_adverb),
          }
        : null,
      line1_cloze_blanks: (() => {
        const pattern = line1ClozeBlankPattern(roll);
        const participle = line1ParticipleSurface(roll);
        const infinitive = line1InfinitiveSurface(roll);
        const conjugated = line1PresentVerbSurface(roll);
        if (!pattern) return { pattern: "non_compound" };
        if (pattern === "conjugated_verb") {
          return {
            pattern,
            line1_conjugated_verb: conjugated,
            note: `Blank the conjugated form "${conjugated}". Negative: "ne ______ pas" (one blank). NEVER pre-fill the conjugated form (including imperative Restez / Reste / Restons), a compound past, or aller + infinitive.`,
          };
        }
        if (pattern === "aller_and_infinitive") {
          return {
            pattern,
            line1_infinitive: infinitive,
            note: `Blank BOTH the present of aller AND the infinitive "${infinitive}". Negative: "ne ______ pas ______". NEVER pre-fill va/vais/vont/allons/allez. Canonical is aller + infinitive ("va descendre"), never futur simple.`,
          };
        }
        return {
          pattern,
          line1_participle: participle,
          note:
            pattern === "aux_only"
              ? `Blank ONLY the auxiliary. Keep "${participle}" visible. Negative: "ne ______ pas ${participle}". NEVER pre-fill n'a/n'ont/sont.`
              : `Blank BOTH auxiliary and past participle. Negative: "ne ______ pas ______". NEVER write "n'a ______ pas ______". Do not print "${participle}".`,
        };
      })(),
      modifier_adjective: roll.modifier_adjective?.lemma ?? null,
      relative_or_demo_pronoun: roll.relative_or_demo_pronoun?.lemma ?? null,
      target_clitics: roll.target_clitics,
      subject: {
        surface: roll.subject.lemma,
        prompt_surface: subjectPromptSurface(roll),
        metadata: roll.subject.metadata,
        gender_must_be_visible_in_line1_prompt: Boolean(subjectGenderCue(roll)),
        imperative_person_must_be_visible_in_line1_prompt: Boolean(personCue),
        imperative_person_cue: personCue ? formatImperativePersonCue(personCue) : null,
      },
      line2_instruction_policy: {
        language: "french",
        spell: "Réécrivez",
        never: ["Rewrite", "Rewite"],
        mention_subject_when_canonical_uses_pronoun: true,
        do_not_print_target_clitics: true,
        do_not_print_subject_pronoun_as_answer: true,
      },
      active_mechanics: roll.active_mechanics,
    };

    const prompt = `Render a natural, idiomatic French 2-line drill from this exact 6-stage syntactic roll:\n${JSON.stringify(compactSpec, null, 2)}`;

    const data = await generateStructuredJson({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt,
      responseSchema: PROMPT_RENDER_SCHEMA,
      zodSchema: PromptRenderOutputSchema,
      temperature: 0.35,
    });

    return { data: withSoftContextHint(await applyNaturalnessCheck(data, roll), roll), provider: "gemini" };
  } catch (err) {
    console.error("[renderDrillPrompt] Gemini error, using fallback:", err);
    return {
      data: withSoftContextHint(
        await applyNaturalnessCheck(ensureRequiredComplementVisible(buildFallbackPrompt(roll), roll), roll),
        roll
      ),
      provider: "fallback",
    };
  }
}

function withSoftContextHint(prompt: PromptRenderOutput, roll: RollResult): PromptRenderOutput {
  return {
    ...ensureIndefiniteCodCue(ensureLine2InstructionMatchesGrade(prompt, roll), roll),
    context_hint: softenContextHint(prompt.context_hint ?? "", roll.target_clitics),
  };
}
