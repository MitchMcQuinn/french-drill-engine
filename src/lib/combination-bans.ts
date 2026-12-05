import type { CombinationBanKind, CombinationBanRecord } from "@/lib/types";

export type SystemCombinationBan = {
  id: string;
  kind: CombinationBanKind;
  clause_code: string | null;
  tense_code: string | null;
  frame_code: string | null;
  verb_node_id: string | null;
  verb: string;
  noun_node_id: string | null;
  noun: string;
  label: string;
  notes: string;
  source: "system";
};

/**
 * Built-in roll bans (code-enforced). Shown read-only in the Super Admin UI
 * so operators can review the full ban set alongside manual rules.
 */
export const SYSTEM_COMBINATION_BANS: SystemCombinationBan[] = [
  {
    id: "system:clause_tense:passive:futur_proche",
    kind: "clause_tense",
    clause_code: "passive",
    tense_code: "futur_proche",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Passive × Futur proche",
    notes: "va être + participle / clitic rewrite is vanishingly rare (issue #38).",
    source: "system",
  },
  {
    id: "system:clause_tense:passive:infinitif_passe",
    kind: "clause_tense",
    clause_code: "passive",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Passive × Infinitif passé",
    notes: "Après avoir/être… does not host passive voice.",
    source: "system",
  },
  {
    id: "system:clause_tense:negative:infinitif_passe",
    kind: "clause_tense",
    clause_code: "negative",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Négative × Infinitif passé",
    notes: "Après-avoir drills stay affirmative declarative.",
    source: "system",
  },
  {
    id: "system:clause_tense:interrogative:infinitif_passe",
    kind: "clause_tense",
    clause_code: "interrogative",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Interrogative × Infinitif passé",
    notes: "Après-avoir template is not interrogative.",
    source: "system",
  },
  {
    id: "system:clause_tense:impersonal:infinitif_passe",
    kind: "clause_tense",
    clause_code: "impersonal",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Impersonnelle × Infinitif passé",
    notes: "Dummy-il clauses need a finite tense.",
    source: "system",
  },
  {
    id: "system:clause_tense:emphatic:infinitif_passe",
    kind: "clause_tense",
    clause_code: "emphatic",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Emphatique × Infinitif passé",
    notes: "C'est… qui/que needs a finite tense.",
    source: "system",
  },
  {
    id: "system:clause_tense:coordinated:infinitif_passe",
    kind: "clause_tense",
    clause_code: "coordinated",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Coordonnée × Infinitif passé",
    notes: "Coordination needs finite clauses, not Après-avoir.",
    source: "system",
  },
  {
    id: "system:clause_tense:subordinated:infinitif_passe",
    kind: "clause_tense",
    clause_code: "subordinated",
    tense_code: "infinitif_passe",
    frame_code: null,
    verb_node_id: null,
    verb: "",
    noun_node_id: null,
    noun: "",
    label: "Subordonnée × Infinitif passé",
    notes: "Relative clauses need a finite tense.",
    source: "system",
  },
  {
    id: "system:clause_verb:passive:verb_passer",
    kind: "clause_verb",
    clause_code: "passive",
    tense_code: null,
    frame_code: null,
    verb_node_id: "verb_passer",
    verb: "passer",
    noun_node_id: null,
    noun: "",
    label: "Passive × passer",
    notes:
      "Transitive passer (vacances / réunion) does not passivize with a par-agent (issue #39).",
    source: "system",
  },
];

export function combinationBanLabel(ban: Pick<
  CombinationBanRecord,
  "kind" | "clause_code" | "tense_code" | "frame_code" | "verb" | "noun"
>): string {
  if (ban.kind === "clause_tense") {
    return `${ban.clause_code ?? "?"} × ${ban.tense_code ?? "?"}`;
  }
  if (ban.kind === "clause_verb") {
    return `${ban.clause_code ?? "?"} × ${ban.verb || "?"}`;
  }
  const frame = ban.frame_code ? ` · ${ban.frame_code}` : "";
  return `${ban.verb || "?"} × ${ban.noun || "?"}${frame}`;
}

export function isClauseTenseBanned(
  clauseCode: string,
  tenseCode: string,
  bans: CombinationBanRecord[] | undefined
): boolean {
  if (!bans?.length) return false;
  return bans.some(
    (ban) =>
      ban.active &&
      ban.kind === "clause_tense" &&
      ban.clause_code === clauseCode &&
      ban.tense_code === tenseCode
  );
}

export function isClauseVerbBanned(
  clauseCode: string,
  verbNodeId: string,
  bans: CombinationBanRecord[] | undefined
): boolean {
  if (!bans?.length) return false;
  return bans.some(
    (ban) =>
      ban.active &&
      ban.kind === "clause_verb" &&
      ban.clause_code === clauseCode &&
      ban.verb_node_id === verbNodeId
  );
}

export function isVerbNounFrameBanned(
  frameCode: string,
  verbNodeId: string,
  nounNodeId: string,
  bans: CombinationBanRecord[] | undefined
): boolean {
  if (!bans?.length) return false;
  return bans.some(
    (ban) =>
      ban.active &&
      ban.kind === "verb_noun_frame" &&
      ban.verb_node_id === verbNodeId &&
      ban.noun_node_id === nounNodeId &&
      (!ban.frame_code || ban.frame_code === frameCode)
  );
}
