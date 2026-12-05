import type {
  AdaptiveRollRuleKind,
  AdaptiveRollRuleRecord,
  PromptRenderOutput,
  RollResult,
} from "@/lib/types";

export const ADAPTIVE_RULE_HIT_THRESHOLD = 2;
export const ADAPTIVE_RULE_MAX_ACTIVE = 12;

export type AdaptiveReasonFamily = "locative_pair" | "direct_object_pair";

export type AdaptiveRuleCandidate = {
  ruleKey: string;
  kind: AdaptiveRollRuleKind;
  frameCode: string;
  verbNodeId: string;
  verb: string;
  nounNodeId: string;
  noun: string;
  reasonFamily: AdaptiveReasonFamily;
  triggerReason: string;
};

function frameCodeFromRoll(roll: RollResult): string {
  return (roll.syntactic_frame.metadata.code as string) ?? "labile_intransitive";
}

function isDirectObjectFrameCode(code: string): boolean {
  return (
    code === "labile_transitive" ||
    code === "standard_transitive" ||
    code === "core_avoir" ||
    code === "core_aux_avoir"
  );
}

function isLocativeIntransitiveFrameCode(code: string): boolean {
  return (
    code === "labile_intransitive" ||
    code === "standard_intransitive" ||
    code === "core_etre" ||
    code === "core_aux_etre"
  );
}

function normalizeReason(reason: string): string {
  return reason.trim().toLowerCase();
}

export function inferAdaptiveReasonFamily(reason: string): AdaptiveReasonFamily | null {
  const text = normalizeReason(reason);
  if (!text) return null;
  if (
    /\b(locative|location|place|preposition|prep|destination|origin|departure|arrival)\b/i.test(
      text
    )
  ) {
    return "locative_pair";
  }
  if (/\b(collocation|object|direct object|transitive|cod)\b/i.test(text)) {
    return "direct_object_pair";
  }
  return null;
}

export function candidateAdaptiveRuleFromReroll(params: {
  reason: string;
  roll: RollResult;
  prompt?: PromptRenderOutput | null;
}): AdaptiveRuleCandidate | null {
  const reasonFamily = inferAdaptiveReasonFamily(params.reason);
  if (!reasonFamily) return null;

  const noun = params.roll.complement_noun;
  if (!noun) return null;

  const frameCode = frameCodeFromRoll(params.roll);
  const kind =
    reasonFamily === "locative_pair"
      ? isLocativeIntransitiveFrameCode(frameCode)
        ? "block_locative_pair"
        : null
      : isDirectObjectFrameCode(frameCode)
        ? "block_direct_object_pair"
        : null;
  if (!kind) return null;

  return {
    ruleKey: [kind, frameCode, params.roll.verb.node_id, noun.node_id].join("|"),
    kind,
    frameCode,
    verbNodeId: params.roll.verb.node_id,
    verb: params.roll.verb.lemma ?? "",
    nounNodeId: noun.node_id,
    noun: noun.lemma ?? "",
    reasonFamily,
    triggerReason: params.reason.trim() || "unspecified",
  };
}

export function adaptiveRuleApplies(
  rules: AdaptiveRollRuleRecord[] | undefined,
  frameCode: string,
  verbNodeId: string,
  nounNodeId: string
): boolean {
  if (!rules?.length) return false;
  return rules.some(
    (rule) =>
      rule.active &&
      rule.frame_code === frameCode &&
      rule.verb_node_id === verbNodeId &&
      rule.noun_node_id === nounNodeId
  );
}

export function explainAdaptiveRule(rule: AdaptiveRollRuleRecord): string {
  const pair = `${rule.verb} × ${rule.noun}`;
  if (rule.kind === "block_locative_pair") {
    return `${pair} is temporarily blocked for locative rolls after repeated locative/preposition denials.`;
  }
  return `${pair} is temporarily blocked for direct-object rolls after repeated object/collocation denials.`;
}
