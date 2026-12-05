import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseRerollBatchCount, REROLL_BATCH_MAX } from "@/lib/reroll-batch";
import {
  consumeRerollBatchNdjsonStream,
  parseRerollBatchStreamLine,
  rerollBatchProgressLabel,
  rerollBatchProgressPercent,
} from "@/lib/reroll-batch-progress";

const ROOT = process.cwd();

describe("reroll batch generate", () => {
  it("clamps count to 1..100", () => {
    expect(parseRerollBatchCount(0)).toBe(0);
    expect(parseRerollBatchCount(-3)).toBe(0);
    expect(parseRerollBatchCount("12")).toBe(12);
    expect(parseRerollBatchCount(1000)).toBe(REROLL_BATCH_MAX);
  });

  it("parses NDJSON progress events and progress labels", () => {
    expect(
      parseRerollBatchStreamLine(
        JSON.stringify({
          type: "progress",
          completed: 3,
          requested: 100,
          outcomes: { approve: 2 },
          deny_reasons: { awkward: 1 },
          errors: [],
        })
      )
    ).toMatchObject({ type: "progress", completed: 3, requested: 100 });
    expect(
      parseRerollBatchStreamLine(
        JSON.stringify({
          type: "done",
          completed: 100,
          requested: 100,
          outcomes: {},
          deny_reasons: {},
          denials_logged: 4,
          errors: [],
        })
      )
    ).toMatchObject({ type: "done", denials_logged: 4 });
    expect(parseRerollBatchStreamLine("not-json")).toBeNull();
    expect(rerollBatchProgressPercent(25, 100)).toBe(25);
    expect(rerollBatchProgressPercent(0, 100)).toBe(0);
    expect(rerollBatchProgressLabel(7, 100)).toBe("7 / 100");
  });

  it("consumes an NDJSON progress stream", async () => {
    const text =
      `${JSON.stringify({
        type: "progress",
        completed: 1,
        requested: 2,
        outcomes: {},
        deny_reasons: {},
        errors: [],
      })}\n` +
      `${JSON.stringify({
        type: "done",
        completed: 2,
        requested: 2,
        outcomes: { approve: 2 },
        deny_reasons: {},
        denials_logged: 0,
        errors: [],
      })}\n`;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    });
    const events: Array<{ type: string; completed: number }> = [];
    const done = await consumeRerollBatchNdjsonStream(stream, (event) => {
      events.push({ type: event.type, completed: event.completed });
    });
    expect(events).toEqual([
      { type: "progress", completed: 1 },
      { type: "done", completed: 2 },
    ]);
    expect(done?.completed).toBe(2);
  });

  it("exposes an admin/internal batch route and a Rerolls UI control", () => {
    const route = fs.readFileSync(
      path.resolve(ROOT, "src/app/api/rerolls/batch/route.ts"),
      "utf8"
    );
    const panel = fs.readFileSync(
      path.resolve(ROOT, "src/components/RerollCatalogPanel.tsx"),
      "utf8"
    );
    expect(route).toContain("runRerollBatchGenerate");
    expect(route).toContain("isInternalMachineBatch");
    expect(route).toContain("x-encore-batch-token");
    expect(route).toContain("stream");
    expect(route).toContain("application/x-ndjson");
    expect(route).toContain("onProgress");
    expect(panel).toContain("data-reroll-batch-generate");
    expect(panel).toContain("data-reroll-batch-progress");
    expect(panel).toContain('stream: true');
    expect(panel).toContain("consumeRerollBatchNdjsonStream");
    expect(panel).toContain("/api/rerolls/batch");
  });
});
