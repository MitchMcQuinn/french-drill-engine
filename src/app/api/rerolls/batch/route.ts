import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
  viewerDataKey,
} from "@/lib/api-guard";
import {
  parseRerollBatchCount,
  runRerollBatchGenerate,
  toRerollBatchDoneEvent,
} from "@/lib/reroll-batch";

export const dynamic = "force-dynamic";
/** Long batch of Gemini-gated generates (up to 100). */
export const maxDuration = 800;

const BodySchema = z
  .object({
    count: z.union([z.number(), z.string()]).optional(),
    stream: z.boolean().optional(),
  })
  .optional();

/**
 * Machine-local batch jobs (fly ssh) pass SESSION_SECRET as a one-off header.
 * Public edge requests always go through admin Google auth instead.
 */
function isInternalMachineBatch(request: Request): boolean {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) return false;
  // Refuse anything that clearly arrived via Fly's public proxy.
  if (request.headers.get("fly-client-ip") || request.headers.get("fly-request-id")) {
    return false;
  }
  return request.headers.get("x-encore-batch-token") === secret;
}

export async function POST(request: Request) {
  let viewerId = "batch:internal";

  if (!isInternalMachineBatch(request)) {
    const caller = await requireApiCaller(
      request,
      "reroll-batch",
      API_RATE_LIMITS.rerollBatch
    );
    if (caller instanceof Response) return caller;
    const forbidden = requireRole(caller, "admin");
    if (forbidden) return forbidden;
    viewerId = viewerDataKey(caller);
  }

  const body = await readJsonBody(request, API_MAX_BODY_BYTES);
  if (!body.ok) return body.response;
  const parsed = BodySchema.safeParse(body.value);
  const count = parseRerollBatchCount(parsed.success ? parsed.data?.count : 100);
  if (count <= 0) {
    return jsonPrivate({ error: "count must be between 1 and 100." }, { status: 400 });
  }
  const stream = Boolean(parsed.success && parsed.data?.stream);

  if (!stream) {
    const result = await runRerollBatchGenerate({ count, viewerId });
    return jsonPrivate(result);
  }

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (payload: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      };
      // Keep proxies from idle-closing the stream while Gemini is thinking.
      const heartbeat = setInterval(() => {
        try {
          write({ type: "heartbeat", at: new Date().toISOString() });
        } catch {
          // Controller may already be closed.
        }
      }, 10_000);
      try {
        const result = await runRerollBatchGenerate({
          count,
          viewerId,
          onProgress: (event) => write(event),
        });
        write(toRerollBatchDoneEvent(result));
      } catch (err) {
        const message = err instanceof Error ? err.message : "Batch generate failed.";
        write({
          type: "done",
          requested: count,
          completed: 0,
          outcomes: {},
          deny_reasons: {},
          catalog_hits: 0,
          denials_logged: 0,
          errors: [message],
        });
      } finally {
        clearInterval(heartbeat);
        controller.close();
      }
    },
  });

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
