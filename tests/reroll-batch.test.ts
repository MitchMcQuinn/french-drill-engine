import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import {
  isRerollBatchCatalogHit,
  parseRerollBatchCount,
  REROLL_BATCH_MAX,
} from "@/lib/reroll-batch";
import {
  runRerollBatchClientSteps,
} from "@/lib/reroll-batch-client";
import {
  consumeRerollBatchNdjsonStream,
  isRerollBatchTransientError,
  mergeCountMaps,
  parseRerollBatchStreamLine,
  rerollBatchProgressLabel,
  rerollBatchProgressPercent,
  summarizeRerollBatchNote,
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
    expect(parseRerollBatchStreamLine(JSON.stringify({ type: "heartbeat" }))).toBeNull();
    expect(parseRerollBatchStreamLine("not-json")).toBeNull();
    expect(rerollBatchProgressPercent(25, 100)).toBe(25);
    expect(rerollBatchProgressPercent(0, 100)).toBe(0);
    expect(rerollBatchProgressLabel(7, 100)).toBe("7 / 100");
    expect(
      summarizeRerollBatchNote({
        completed: 2,
        requested: 3,
        denialsLogged: 1,
        catalogHits: 1,
        denyReasons: { awkward: 1 },
        errors: ["network boom"],
      })
    ).toContain("Generated 2/3");
    expect(
      summarizeRerollBatchNote({
        completed: 2,
        requested: 3,
        denialsLogged: 1,
        catalogHits: 1,
        denyReasons: { awkward: 1 },
        errors: ["network boom"],
      })
    ).toContain("Already in catalog: 1");
    expect(isRerollBatchCatalogHit({ outcome: "approve", llmProvider: "catalog" })).toBe(true);
    expect(
      isRerollBatchCatalogHit({ outcome: "catalog_fallback", llmProvider: "catalog" })
    ).toBe(true);
    expect(isRerollBatchCatalogHit({ outcome: "approve", llmProvider: "gemini" })).toBe(false);
    expect(isRerollBatchTransientError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRerollBatchTransientError(new Error("validation failed"))).toBe(false);
    expect(mergeCountMaps({ a: 1 }, { a: 2, b: 3 })).toEqual({ a: 3, b: 3 });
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

  it("runs client-side stepped batches and refreshes after each step", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            requested: 1,
            completed: 1,
            outcomes: { approve: 1 },
            deny_reasons: {},
            catalog_hits: 1,
            denials_logged: 0,
            errors: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            requested: 1,
            completed: 1,
            outcomes: { approve: 1 },
            deny_reasons: {},
            catalog_hits: 0,
            denials_logged: 0,
            errors: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            requested: 1,
            completed: 1,
            outcomes: { approve: 1 },
            deny_reasons: {},
            catalog_hits: 1,
            denials_logged: 0,
            errors: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const progressTicks: number[] = [];
    const catalogTicks: number[] = [];
    const refreshTicks: number[] = [];
    const done = await runRerollBatchClientSteps({
      count: 3,
      onProgress: (p) => {
        progressTicks.push(p.attempted);
        catalogTicks.push(p.catalog_hits);
      },
      onStepComplete: async (p) => {
        refreshTicks.push(p.attempted);
      },
    });

    expect(done.completed).toBe(3);
    expect(done.attempted).toBe(3);
    expect(done.catalog_hits).toBe(2);
    expect(progressTicks).toEqual([0, 1, 2, 3]);
    expect(catalogTicks).toEqual([0, 1, 1, 2]);
    expect(refreshTicks).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const firstCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(firstCall[1]?.body))).toEqual({ count: 1 });

    vi.unstubAllGlobals();
  });

  it("retries a transient network error on a single step", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            requested: 1,
            completed: 1,
            outcomes: { approve: 1 },
            deny_reasons: {},
            catalog_hits: 0,
            denials_logged: 0,
            errors: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const done = await runRerollBatchClientSteps({
      count: 1,
      onProgress: () => undefined,
    });
    expect(done.completed).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.unstubAllGlobals();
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
    const batch = fs.readFileSync(path.resolve(ROOT, "src/lib/reroll-batch.ts"), "utf8");
    const fly = fs.readFileSync(path.resolve(ROOT, "fly.toml"), "utf8");
    expect(route).toContain("runRerollBatchGenerate");
    expect(route).toContain("isInternalMachineBatch");
    expect(route).toContain("x-encore-batch-token");
    expect(route).toContain("stream");
    expect(route).toContain("application/x-ndjson");
    expect(route).toContain("heartbeat");
    expect(route).toContain("onProgress");
    expect(batch).toContain("catalog_hits");
    expect(batch).toContain("isRerollBatchCatalogHit");
    expect(panel).toContain("data-reroll-batch-generate");
    expect(panel).toContain("data-reroll-batch-progress");
    expect(panel).toContain("data-reroll-batch-catalog-hits");
    expect(panel).toContain("Already in catalog");
    expect(panel).toContain("runRerollBatchClientSteps");
    expect(panel).toContain("reloadCatalog({ soft: true })");
    const client = fs.readFileSync(
      path.resolve(ROOT, "src/lib/reroll-batch-client.ts"),
      "utf8"
    );
    expect(client).toContain("/api/rerolls/batch");
    expect(client).toContain("count: 1");
    expect(client).toContain("isRerollBatchTransientError");
    expect(fly).toContain("idle_timeout");
  });
});
