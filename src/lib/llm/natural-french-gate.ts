import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import type { PromptRenderOutput, RollResult } from "@/lib/types";
import { generateStructuredJson, isGeminiConfigured } from "./client";

/** Initial generate plus this many silent regenerations. Never an unbounded loop. */
export const NATURAL_FRENCH_GATE_MAX_ATTEMPTS = 3;

/** QA only: pause after a forced deny so the retry spinner is observable in the browser. */
export const NATURAL_FRENCH_GATE_QA_DENY_PAUSE_MS = 600;

export const NATURAL_FRENCH_GATE_DECISIONS = ["approve", "deny"] as const;
export type NaturalFrenchGateDecision = (typeof NATURAL_FRENCH_GATE_DECISIONS)[number];

export type NaturalFrenchGateOutcome = "approve" | "retry_cap" | "catalog_fallback";

export interface NaturalFrenchGateVerdict {
  decision: NaturalFrenchGateDecision;
  reason: string;
}

export interface NaturalFrenchGateAttemptLog {
  attempt: number;
  decision: NaturalFrenchGateDecision;
  reason: string;
  line1_prompt: string;
}

export interface NaturalFrenchGateLoopResult<T> {
  payload: T;
  attempts: number;
  outcome: NaturalFrenchGateOutcome;
  logs: NaturalFrenchGateAttemptLog[];
}

const NaturalFrenchGateVerdictSchema = z.object({
  decision: z.enum(NATURAL_FRENCH_GATE_DECISIONS),
  reason: z.string().min(1),
});

const NATURAL_FRENCH_GATE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    decision: { type: Type.STRING, enum: [...NATURAL_FRENCH_GATE_DECISIONS] },
    reason: { type: Type.STRING },
  },
  required: ["decision", "reason"],
};

export const NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION = `You are a native French speaker judging a language-learning drill. APPROVE or DENY only. Do not rewrite, repair, or suggest a replacement sentence.

APPROVE when:
- The cloze and both canonical sentences sound like natural, idiomatic French a person would say
- The situation is logically coherent (the verb and complement collocate; Line 2 is the same event as Line 1)

DENY when:
- The French is unidiomatic, calqued, or machine-translated
- The situation does not make sense (wrong locative, a verb that cannot take that object, Line 1 and Line 2 describe different events)
- The rolled clause_form is Coordonnée / coordinated and the cloze or canonical Line 1 is a single clause (no et / ou / mais / donc / or / ni / car / puis joining a second finite clause). "Marie va ouvrir cette cave." is DENY. "Marie va ouvrir cette cave, et elle part." is APPROVE. Joining two NPs ("et cette porte") is still DENY.

Keep DENY for real problems, not textbook stiffness. Reason: one short English sentence. Never mention grammar node ids.`;

export function parseForceNaturalGateDenies(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), NATURAL_FRENCH_GATE_MAX_ATTEMPTS);
}

export function logNaturalFrenchGateAttempt(entry: NaturalFrenchGateAttemptLog): void {
  const payload = {
    attempt: entry.attempt,
    decision: entry.decision,
    reason: entry.reason,
    line1_prompt: entry.line1_prompt,
  };
  if (entry.decision === "deny") {
    console.info("[natural-french-gate] DENY", payload);
    return;
  }
  console.info("[natural-french-gate] APPROVE", payload);
}

function gatePrompt(prompt: PromptRenderOutput, roll: RollResult): string {
  return `Judge whether this drill sounds like natural French and makes logical sense. Return APPROVE or DENY, not a rewrite.

Verb: ${roll.verb.lemma}
Frame: ${roll.syntactic_frame.lemma}
Clause form: ${roll.clause_form.lemma}
Complement: ${roll.complement_phrase}
Subject: ${roll.subject.lemma}

Cloze (line1_prompt): ${prompt.line1_prompt}
Canonical Line 1: ${prompt.expected_line1_canonical}
Canonical Line 2: ${prompt.expected_line2_canonical}
Line 2 instruction: ${prompt.line2_instruction}`;
}

/**
 * LLM quality gate. Approve/deny only — never rewrites the drill.
 * Fail-open when Gemini is missing or the judge call errors so Practice is not blocked.
 */
export async function judgeNaturalFrench(
  prompt: PromptRenderOutput,
  roll: RollResult
): Promise<NaturalFrenchGateVerdict> {
  if (!isGeminiConfigured()) {
    return { decision: "approve", reason: "gemini_unconfigured" };
  }

  try {
    return await generateStructuredJson({
      systemInstruction: NATURAL_FRENCH_GATE_SYSTEM_INSTRUCTION,
      prompt: gatePrompt(prompt, roll),
      responseSchema: NATURAL_FRENCH_GATE_RESPONSE_SCHEMA,
      zodSchema: NaturalFrenchGateVerdictSchema,
      temperature: 0,
    });
  } catch (err) {
    console.error("[natural-french-gate] judge failed, failing open:", err);
    return { decision: "approve", reason: "gate_error" };
  }
}

function promptFromPayload(payload: unknown): string {
  if (
    payload &&
    typeof payload === "object" &&
    "prompt" in payload &&
    payload.prompt &&
    typeof payload.prompt === "object" &&
    "line1_prompt" in payload.prompt &&
    typeof payload.prompt.line1_prompt === "string"
  ) {
    return payload.prompt.line1_prompt;
  }
  return "";
}

/**
 * Post-generation approve/deny loop. On deny, regenerate a fresh drill.
 * Stops at maxAttempts and serves the last payload (retry cap), never unbounded.
 */
export async function runNaturalFrenchGateLoop<T>(params: {
  generate: () => Promise<T>;
  judge: (payload: T) => Promise<NaturalFrenchGateVerdict>;
  maxAttempts?: number;
  forceDenies?: number;
  qaDenyPauseMs?: number;
  log?: (entry: NaturalFrenchGateAttemptLog) => void;
  /** Fired on every deny so admins can catalog why a regenerate was needed. */
  onDeniedAttempt?: (info: {
    entry: NaturalFrenchGateAttemptLog;
    payload: T;
    willReroll: boolean;
    maxAttempts: number;
  }) => void;
}): Promise<NaturalFrenchGateLoopResult<T>> {
  const maxAttempts = Math.max(1, params.maxAttempts ?? NATURAL_FRENCH_GATE_MAX_ATTEMPTS);
  const forceDenies = Math.max(0, Math.min(params.forceDenies ?? 0, maxAttempts));
  const pauseMs =
    params.qaDenyPauseMs ?? (forceDenies > 0 ? NATURAL_FRENCH_GATE_QA_DENY_PAUSE_MS : 0);
  const log = params.log ?? logNaturalFrenchGateAttempt;
  const logs: NaturalFrenchGateAttemptLog[] = [];

  let lastPayload: T | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const payload = await params.generate();
    lastPayload = payload;

    const verdict =
      attempt <= forceDenies
        ? { decision: "deny" as const, reason: "forced_deny" }
        : await params.judge(payload);

    const entry: NaturalFrenchGateAttemptLog = {
      attempt,
      decision: verdict.decision,
      reason: verdict.reason,
      line1_prompt: promptFromPayload(payload),
    };
    logs.push(entry);
    log(entry);

    if (verdict.decision === "approve") {
      return { payload, attempts: attempt, outcome: "approve", logs };
    }

    const willReroll = attempt < maxAttempts;
    params.onDeniedAttempt?.({ entry, payload, willReroll, maxAttempts });

    if (pauseMs > 0 && willReroll) {
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  }

  if (lastPayload === undefined) {
    throw new Error("Natural French gate produced no drill.");
  }

  console.warn("[natural-french-gate] retry cap reached, serving last drill", {
    attempts: maxAttempts,
    reasons: logs.map((entry) => entry.reason),
  });

  return {
    payload: lastPayload,
    attempts: maxAttempts,
    outcome: "retry_cap",
    logs,
  };
}
