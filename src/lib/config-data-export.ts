import type {
  CombinationBanRecord,
  PromptRenderOutput,
  RollResult,
  VerbConjugationTable,
} from "@/lib/types";

export const CONFIG_DATA_EXPORT_VERSION = 1 as const;

/** Full shared-catalog row for backup / migration. */
export type SharedDrillExportRow = {
  catalog_key: string;
  approved: boolean;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
  roll: RollResult | null;
  prompt: PromptRenderOutput | null;
  conjugation_table: VerbConjugationTable | null;
};

/** Gate reroll shape for export — kept structural to avoid db↔lib cycles. */
export type GateRerollExportRow = {
  id: string;
  created_at: string;
  catalog_key: string;
  attempt: number;
  max_attempts: number;
  reason: string;
  will_reroll: boolean;
  verb: string;
  tense: string;
  clause_form: string;
  frame: string;
  subject: string;
  complement: string;
  line1_prompt: string;
  expected_line1: string;
  expected_line2: string;
  llm_provider: string;
  roll: RollResult | null;
  prompt: PromptRenderOutput | null;
  viewer_id: string;
  ban_applied: boolean;
  ban_kind: string | null;
  ban_id: string | null;
  ban_label: string;
};

export type ConfigDataExport = {
  version: typeof CONFIG_DATA_EXPORT_VERSION;
  exported_at: string;
  counts: {
    shared_drills: number;
    gate_rerolls: number;
    combination_bans: number;
  };
  shared_drills: SharedDrillExportRow[];
  gate_rerolls: GateRerollExportRow[];
  combination_bans: CombinationBanRecord[];
};

export function buildConfigDataExport(params: {
  shared_drills: SharedDrillExportRow[];
  gate_rerolls: GateRerollExportRow[];
  combination_bans: CombinationBanRecord[];
  exported_at?: string;
}): ConfigDataExport {
  const exported_at = params.exported_at ?? new Date().toISOString();
  return {
    version: CONFIG_DATA_EXPORT_VERSION,
    exported_at,
    counts: {
      shared_drills: params.shared_drills.length,
      gate_rerolls: params.gate_rerolls.length,
      combination_bans: params.combination_bans.length,
    },
    shared_drills: params.shared_drills,
    gate_rerolls: params.gate_rerolls,
    combination_bans: params.combination_bans,
  };
}

/** Safe download basename, e.g. `encore-config-data-2026-12-05T17-45-00Z.json`. */
export function configDataExportFilename(exportedAt = new Date()): string {
  const stamp = exportedAt.toISOString().replace(/[:.]/g, "-");
  return `encore-config-data-${stamp}.json`;
}
