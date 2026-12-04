import type { GeneratedDrillPayload } from "@/lib/types";
import { decisionsFromRoll } from "@/lib/roll-tree-wait";
import type { RollResult } from "@/lib/types";

export const GENERATE_NDJSON_ACCEPT = "application/x-ndjson" as const;
export const GENERATE_NDJSON_CONTENT_TYPE = "application/x-ndjson; charset=utf-8" as const;

export type GenerateDecisionsEvent = {
  type: "decisions";
  decisions: string[];
};

export type GenerateCompleteEvent = {
  type: "complete";
} & GeneratedDrillPayload;

export type GenerateErrorEvent = {
  type: "error";
  error: string;
};

export type GenerateStreamEvent =
  | GenerateDecisionsEvent
  | GenerateCompleteEvent
  | GenerateErrorEvent;

export function decisionsEventFromRoll(roll: RollResult): GenerateDecisionsEvent {
  return { type: "decisions", decisions: decisionsFromRoll(roll) };
}

export function encodeNdjsonLine(event: GenerateStreamEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/**
 * Read an NDJSON generate response. Invokes onDecisions whenever a real roll
 * is reported; returns the final payload from the complete event.
 */
export async function readGenerateNdjsonStream(
  res: Response,
  onDecisions?: (decisions: string[]) => void
): Promise<GeneratedDrillPayload> {
  if (!res.body) {
    throw new Error("Generate response had no body.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete: GeneratedDrillPayload | null = null;
  let streamError: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line) continue;
      const parsed = JSON.parse(line) as GenerateStreamEvent;
      if (parsed.type === "decisions") {
        onDecisions?.(parsed.decisions);
      } else if (parsed.type === "complete") {
        complete = {
          roll: parsed.roll,
          prompt: parsed.prompt,
          llm_provider: parsed.llm_provider,
        };
      } else if (parsed.type === "error") {
        streamError = parsed.error;
      }
    }
  }

  const trailing = buffer.trim();
  if (trailing) {
    const parsed = JSON.parse(trailing) as GenerateStreamEvent;
    if (parsed.type === "decisions") {
      onDecisions?.(parsed.decisions);
    } else if (parsed.type === "complete") {
      complete = {
        roll: parsed.roll,
        prompt: parsed.prompt,
        llm_provider: parsed.llm_provider,
      };
    } else if (parsed.type === "error") {
      streamError = parsed.error;
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }
  if (!complete) {
    throw new Error("Generate stream ended without a drill.");
  }
  return complete;
}

/** Prefer NDJSON when available; fall back to a single JSON body. */
export async function readGenerateResponse(
  res: Response,
  onDecisions?: (decisions: string[]) => void
): Promise<GeneratedDrillPayload> {
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/x-ndjson")) {
    return readGenerateNdjsonStream(res, onDecisions);
  }

  const data = (await res.json()) as GeneratedDrillPayload & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Failed to generate exercise.");
  }
  if (data.roll) {
    onDecisions?.(decisionsFromRoll(data.roll));
  }
  return {
    roll: data.roll,
    prompt: data.prompt,
    llm_provider: data.llm_provider,
  };
}
