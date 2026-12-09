import { z } from "zod";

export const NODE_CATEGORIES = [
  "clause_form",
  "tense_mood",
  "syntactic_frame",
  "verb",
  "noun",
  "adjective",
  "adverb",
  "determiner",
  "pronoun",
  "preposition",
  "subject",
  "mechanic",
] as const;

export type NodeCategory = (typeof NODE_CATEGORIES)[number];

export const WEIGHTING_MODES = ["static", "dynamic"] as const;
export type WeightingMode = (typeof WEIGHTING_MODES)[number];

export interface NodeConfig {
  enabled: boolean;
  static_weight: number; // 0..100
  dynamic_weight: number; // 0..100
}

export interface NodeStats {
  attempts: number;
  errors: number;
  last_seen: string | null;
}

export interface VerbMetadata {
  valency: Array<
    | "intransitive_motion"
    | "transitive_direct"
    | "transitive_indirect"
    | "reflexive"
    | "impersonal"
    | "copula"
  >;
  aux_intransitive?: "être" | "avoir";
  aux_transitive?: "avoir" | "être";
  aux_reflexive?: "être";
  prepositions: string[];
  required_object_tags?: string[];
  required_location_tags?: string[];
  past_participle?: string;
  elision?: boolean;
  gloss?: string;
  example?: string;
  /** When true, transitive uses never take partitive du/de la as a COD (use un/une or le/la). */
  forbids_partitive_object?: boolean;
  /**
   * When true, the verb must not enter Passive voice. Idiomatic transitive
   * senses (passer des vacances) do not passivize with a par-agent.
   */
  forbids_passive?: boolean;
}

export interface NounMetadata {
  gender: "M" | "F";
  number: "sg" | "pl";
  elision: boolean;
  semantic_tags: string[];
  plural_form?: string;
  gloss?: string;
  /** Countable nouns take un/une or le/la as COD; mass nouns may take du/de la. */
  countability?: "countable" | "mass";
  /** When true, partitive du/de la is an attested COD reading (du fromage, de la tarte). */
  partitive_ok?: boolean;
  /**
   * When false, the noun is a COD (descendre les marches) and must not be
   * rolled as an intransitive locative PP (dans les marches).
   */
  locative_ok?: boolean;
  /** Locative prepositions this noun actually takes (à l'hôtel, dans la cave). */
  locative_prepositions?: string[];
  /** Preferred locative prep when the verb allows it (arriver à l'hôtel). */
  preferred_locative_prep?: string;
  /**
   * When false, skip articles (proper names: à Marie, not à la Marie).
   * Defaults to true.
   */
  takes_article?: boolean;
}

export interface SubjectMetadata {
  gender: "M" | "F";
  number: "sg" | "pl";
  person: 1 | 2 | 3;
  pronoun: string;
  animate: boolean;
  imperative_allowed?: boolean;
  impersonal_only?: boolean;
}

export interface ClauseFormMetadata {
  code:
    | "declarative"
    | "negative"
    | "interrogative"
    | "imperative"
    | "emphatic"
    | "impersonal"
    | "passive"
    | "subordinated";
  label: string;
  description: string;
  phase: 1 | 2 | 3;
}

export interface TenseMoodMetadata {
  code:
    | "passe_compose"
    | "plus_que_parfait"
    | "infinitif_passe"
    | "indicatif_present"
    | "imparfait"
    | "imperatif_present"
    | "futur_proche";
  label: string;
  compound: boolean;
  imperative_only?: boolean;
  phase: 1 | 2 | 3;
}

export interface SyntacticFrameMetadata {
  code:
    | "labile_intransitive"
    | "labile_transitive"
    | "reflexive_preposition"
    | "standard_transitive"
    | "standard_intransitive"
    | "standard_indirect"
    | "core_etre"
    | "core_avoir"
    | "core_aux_etre"
    | "core_aux_avoir";
  label: string;
  description: string;
  requires_transitive?: boolean;
  expected_aux: "être" | "avoir" | "varies";
}

export interface PronounMetadata {
  subtype: "conjoint" | "relatif" | "demonstratif";
  function_role: string;
  replaces?: string;
  elision?: boolean;
}

export interface PrepositionMetadata {
  functions: Array<"location" | "origin" | "time" | "manner" | "destination" | "agent" | "indirect">;
  clitic_target?: "y" | "en" | "lui/leur" | "none";
}

export interface DeterminerMetadata {
  subtype: "definite" | "indefinite" | "partitive" | "possessive" | "demonstrative";
  triggers_agreement: boolean;
  triggers_en: boolean;
  forms: {
    m_sg: string;
    f_sg: string;
    elided_sg?: string;
    pl: string;
  };
}

export interface MechanicMetadata {
  label: string;
  description: string;
  category_group: string;
}

export interface NodeRecord {
  node_id: string;
  category: NodeCategory;
  lemma: string;
  metadata: Record<string, unknown>;
  config: NodeConfig;
  stats: NodeStats;
}

export interface EngineConfigRecord {
  id: string;
  mode: WeightingMode;
  dynamic_floor_pct: number; // e.g. 5
  dynamic_ceiling_pct: number; // e.g. 40
  decay_alpha: number; // e.g. 0.35
  active_phase: 1 | 2 | 3;
  updated_at: string;
}

export interface StageAudit {
  stage: number;
  name: string;
  selected_node_id: string;
  selected_label: string;
  candidate_count: number;
  pruned_reasons: string[];
  effective_probability: number;
}

export type AdaptiveRollRuleKind = "block_locative_pair" | "block_direct_object_pair";

/** Super-admin manual bans: grammar (clause×tense) or lexicon (verb×noun×frame). */
/** Grammar×grammar, grammar×lexicon, or lexicon×lexicon(+optional frame). */
export type CombinationBanKind =
  | "clause_tense"
  | "clause_verb"
  | "verb_noun_frame";

export interface CombinationBanRecord {
  id: string;
  kind: CombinationBanKind;
  clause_code: string | null;
  tense_code: string | null;
  frame_code: string | null;
  verb_node_id: string | null;
  verb: string;
  noun_node_id: string | null;
  noun: string;
  notes: string;
  active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface AdaptiveRollRuleRecord {
  rule_key: string;
  kind: AdaptiveRollRuleKind;
  frame_code: string;
  verb_node_id: string;
  verb: string;
  noun_node_id: string;
  noun: string;
  reason_family: string;
  trigger_reason: string;
  hit_count: number;
  active: boolean;
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  last_seen_catalog_key: string;
  viewer_id: string;
}

export interface RollResult {
  roll_id: string;
  mode_used: WeightingMode;
  clause_form: NodeRecord;
  tense_mood: NodeRecord;
  syntactic_frame: NodeRecord;
  verb: NodeRecord;
  locked_auxiliary: "être" | "avoir";
  locked_preposition: string | null;
  complement_noun: NodeRecord | null;
  determiner_mode: "definite" | "indefinite" | "indefinite_partitive" | "none";
  determiner_surface: string | null;
  complement_phrase: string | null;
  modifier_adverb: NodeRecord | null;
  modifier_adjective: NodeRecord | null;
  relative_or_demo_pronoun: NodeRecord | null;
  target_clitics: string[];
  subject: NodeRecord;
  active_mechanics: string[];
  stage_audits: StageAudit[];
}

// ==========================================
// LLM Contract 1: Vocabulary Auto-Tagger
// ==========================================
export const AutoTagOutputSchema = z.object({
  category: z.enum(["verb", "noun", "adjective", "adverb", "preposition", "determiner", "pronoun"]),
  lemma: z.string().min(1),
  gloss: z.string().min(1),
  gender: z.enum(["M", "F"]).nullable().optional(),
  number: z.enum(["sg", "pl"]).nullable().optional(),
  elision: z.boolean(),
  plural_form: z.string().nullable().optional(),
  valency: z
    .array(
      z.enum([
        "intransitive_motion",
        "transitive_direct",
        "transitive_indirect",
        "reflexive",
        "impersonal",
      ])
    )
    .optional(),
  aux_intransitive: z.enum(["être", "avoir"]).nullable().optional(),
  aux_transitive: z.enum(["avoir", "être"]).nullable().optional(),
  past_participle: z.string().nullable().optional(),
  prepositions: z.array(z.string()).default([]),
  semantic_tags: z.array(z.string()).default([]),
  required_object_tags: z.array(z.string()).default([]),
  required_location_tags: z.array(z.string()).default([]),
  countability: z.enum(["countable", "mass"]).nullable().optional(),
  partitive_ok: z.boolean().nullable().optional(),
  forbids_partitive_object: z.boolean().nullable().optional(),
  locative_ok: z.boolean().nullable().optional(),
  locative_prepositions: z.array(z.string()).optional(),
  preferred_locative_prep: z.string().nullable().optional(),
});

export type AutoTagOutput = z.infer<typeof AutoTagOutputSchema>;

// ==========================================
// LLM Contract 2: Prompt Renderer
// ==========================================
export const PromptRenderOutputSchema = z.object({
  target_verb_display: z.string().min(1),
  line1_prompt: z.string().min(1),
  line2_instruction: z.string().min(1),
  context_hint: z.string().optional().default(""),
  expected_line1_canonical: z.string().min(1),
  expected_line2_canonical: z.string().min(1),
});

export type PromptRenderOutput = z.infer<typeof PromptRenderOutputSchema>;

// ==========================================
// LLM Contract 3: Fuzzy Grader & Diff-to-Rule Mapper
// ==========================================
export const GradeOutputSchema = z.object({
  is_correct: z.boolean(),
  line1_correct: z.boolean(),
  line2_correct: z.boolean(),
  canonical_correction: z.string().min(1),
  canonical_line1: z.string().min(1),
  canonical_line2: z.string().min(1),
  /** Primary learner-facing overview (French when bilingual polish succeeds). */
  feedback_summary: z.string().min(1),
  /** English twin of feedback_summary when bilingual polish succeeds. */
  feedback_summary_en: z.string().min(1).optional(),
  error_nodes: z.array(z.string()).default([]),
  mastered_nodes: z.array(z.string()).default([]),
});

export type GradeOutput = z.infer<typeof GradeOutputSchema>;

export const VerbConjugationRowSchema = z.object({
  pronoun: z.string().min(1),
  form: z.string().min(1),
  highlight: z.boolean().optional().default(false),
});

export const VerbConjugationTableSchema = z.object({
  infinitive: z.string().min(1),
  tense_mood_label: z.string().min(1),
  tense_mood_code: z.string().min(1),
  group: z.enum(["1", "2", "3"]),
  group_label: z.string().min(1),
  irregular: z.boolean(),
  irregular_note: z.string().optional().default(""),
  notes: z.string().optional().default(""),
  rows: z.array(VerbConjugationRowSchema).min(1),
});

export type VerbConjugationRow = z.infer<typeof VerbConjugationRowSchema>;
export type VerbConjugationTable = z.infer<typeof VerbConjugationTableSchema>;

export interface GeneratedDrillPayload {
  roll: RollResult;
  prompt: PromptRenderOutput;
  llm_provider: "gemini" | "fallback" | "replay" | "catalog" | "null_catalog";
}
