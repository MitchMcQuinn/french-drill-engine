import { getClauseCode } from "./constraints";
import { normalizeFrenchSurface } from "@/lib/llm/visible-complement";
import type { NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const DECLARATIVE_ID = "clause_declarative";
const NEGATIVE_ID = "clause_negative";

/** ne … pas / n' … pas, including blanks: "Vous ne ______ pas ______ dans l'hôtel." */
const NE_PAS_RE = /\bne\b.{0,48}\bpas\b/;
const N_ELIDED_PAS_RE = /\bn'.{0,48}\bpas\b/;

export function clozeHasNePas(text: string): boolean {
  const n = normalizeFrenchSurface(text);
  if (!n) return false;
  return NE_PAS_RE.test(n) || N_ELIDED_PAS_RE.test(n);
}

export function promptHasNegativeCloze(prompt: PromptRenderOutput): boolean {
  return (
    clozeHasNePas(prompt.line1_prompt) ||
    clozeHasNePas(prompt.expected_line1_canonical) ||
    clozeHasNePas(prompt.expected_line2_canonical)
  );
}

function polarityClauseNode(
  targetId: typeof DECLARATIVE_ID | typeof NEGATIVE_ID,
  template: NodeRecord,
  availableNodes?: NodeRecord[]
): NodeRecord {
  const found = availableNodes?.find((n) => n.node_id === targetId);
  if (found) return found;
  const negative = targetId === NEGATIVE_ID;
  return {
    ...template,
    node_id: targetId,
    lemma: negative ? "Négative" : "Déclarative",
    metadata: {
      ...template.metadata,
      code: negative ? "negative" : "declarative",
      label: negative ? "Negative (ne ... pas)" : "Declarative",
    },
  };
}

function withClauseLemma(display: string, fromLemma: string, toLemma: string): string {
  if (fromLemma && display.includes(fromLemma)) {
    return display.replace(fromLemma, toLemma);
  }
  return display;
}

export function remapClausePolarityNodeId(nodeId: string, roll: RollResult): string {
  const code = getClauseCode(roll.clause_form);
  if (code === "negative" && nodeId === DECLARATIVE_ID) return NEGATIVE_ID;
  if (code === "declarative" && nodeId === NEGATIVE_ID) return DECLARATIVE_ID;
  return nodeId;
}

export function remapGradeNodesToClausePolarity<T extends { error_nodes: string[]; mastered_nodes: string[] }>(
  grade: T,
  roll: RollResult
): T {
  const error_nodes = Array.from(new Set(grade.error_nodes.map((id) => remapClausePolarityNodeId(id, roll))));
  const errorSet = new Set(error_nodes);
  const mastered_nodes = Array.from(
    new Set(grade.mastered_nodes.map((id) => remapClausePolarityNodeId(id, roll)))
  ).filter((id) => !errorSet.has(id));
  return { ...grade, error_nodes, mastered_nodes };
}

/**
 * If Gemini (or a stale client payload) rendered ne…pas on a Déclarative roll,
 * the chip, grammar breakdown, and Analytics node follow the cloze.
 * The reverse (Négative roll, affirmative cloze) is aligned the other way.
 * Interrogative / imperative / passive / etc. are left alone.
 */
export function alignDrillToClozePolarity(
  roll: RollResult,
  prompt: PromptRenderOutput,
  availableNodes?: NodeRecord[]
): { roll: RollResult; prompt: PromptRenderOutput } {
  const code = getClauseCode(roll.clause_form);
  if (code !== "declarative" && code !== "negative") {
    return { roll, prompt };
  }

  const wantsNegative = promptHasNegativeCloze(prompt);
  const isNegative = code === "negative";
  if (wantsNegative === isNegative) {
    return { roll, prompt };
  }

  const targetId = wantsNegative ? NEGATIVE_ID : DECLARATIVE_ID;
  const nextClause = polarityClauseNode(targetId, roll.clause_form, availableNodes);
  const mechanics = new Set(roll.active_mechanics);
  if (wantsNegative) mechanics.add("negation_framing");
  else mechanics.delete("negation_framing");

  const alignedRoll: RollResult = {
    ...roll,
    clause_form: nextClause,
    active_mechanics: Array.from(mechanics),
    stage_audits: roll.stage_audits.map((audit) => {
      if (audit.stage !== 0) return audit;
      return {
        ...audit,
        selected_node_id: nextClause.node_id,
        selected_label: nextClause.lemma,
        pruned_reasons: [
          ...audit.pruned_reasons,
          `Cloze polarity aligned clause form to ${nextClause.lemma}`,
        ],
      };
    }),
  };

  return {
    roll: alignedRoll,
    prompt: {
      ...prompt,
      target_verb_display: withClauseLemma(
        prompt.target_verb_display,
        roll.clause_form.lemma,
        nextClause.lemma
      ),
    },
  };
}
