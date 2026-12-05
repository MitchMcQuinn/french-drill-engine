/** Shared progress events for streaming "Generate N exercises" on Rerolls. */

export type RerollBatchProgressSnapshot = {
  completed: number;
  requested: number;
  outcomes: Record<string, number>;
  deny_reasons: Record<string, number>;
  errors: string[];
};

export type RerollBatchProgressEvent = RerollBatchProgressSnapshot & {
  type: "progress";
};

export type RerollBatchDoneEvent = RerollBatchProgressSnapshot & {
  type: "done";
  denials_logged: number;
};

export type RerollBatchStreamEvent = RerollBatchProgressEvent | RerollBatchDoneEvent;

export function parseRerollBatchStreamLine(line: string): RerollBatchStreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as Record<string, unknown>;
  const completed = typeof row.completed === "number" ? row.completed : null;
  const requested = typeof row.requested === "number" ? row.requested : null;
  if (completed == null || requested == null) return null;
  const outcomes =
    row.outcomes && typeof row.outcomes === "object"
      ? (row.outcomes as Record<string, number>)
      : {};
  const denyReasons =
    row.deny_reasons && typeof row.deny_reasons === "object"
      ? (row.deny_reasons as Record<string, number>)
      : {};
  const errors = Array.isArray(row.errors)
    ? row.errors.filter((e): e is string => typeof e === "string")
    : [];
  if (row.type === "progress") {
    return {
      type: "progress",
      completed,
      requested,
      outcomes,
      deny_reasons: denyReasons,
      errors,
    };
  }
  if (row.type === "done") {
    return {
      type: "done",
      completed,
      requested,
      outcomes,
      deny_reasons: denyReasons,
      denials_logged: typeof row.denials_logged === "number" ? row.denials_logged : 0,
      errors,
    };
  }
  return null;
}

export function rerollBatchProgressPercent(completed: number, requested: number): number {
  if (requested <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((completed / requested) * 100)));
}

export function rerollBatchProgressLabel(completed: number, requested: number): string {
  return `${completed} / ${requested}`;
}

/** Read an NDJSON batch stream and invoke onEvent for each parsed line. */
export async function consumeRerollBatchNdjsonStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: RerollBatchStreamEvent) => void
): Promise<RerollBatchDoneEvent | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let doneEvent: RerollBatchDoneEvent | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const event = parseRerollBatchStreamLine(line);
      if (!event) continue;
      onEvent(event);
      if (event.type === "done") doneEvent = event;
      // Yield so React can paint each tick when several events arrive in one chunk.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const trailing = parseRerollBatchStreamLine(buffer);
  if (trailing) {
    onEvent(trailing);
    if (trailing.type === "done") doneEvent = trailing;
  }
  return doneEvent;
}
