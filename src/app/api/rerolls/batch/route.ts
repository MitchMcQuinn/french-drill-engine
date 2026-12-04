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
import { parseRerollBatchCount, runRerollBatchGenerate } from "@/lib/reroll-batch";

export const dynamic = "force-dynamic";
/** Long batch of Gemini-gated generates (up to 100). */
export const maxDuration = 800;

const BodySchema = z
  .object({
    count: z.union([z.number(), z.string()]).optional(),
  })
  .optional();

/** True for traffic that entered through Fly's public proxy (not `fly ssh` → localhost). */
function isPublicEdgeRequest(request: Request): boolean {
  return Boolean(
    request.headers.get("fly-client-ip") ||
      request.headers.get("fly-request-id") ||
      request.headers.get("x-forwarded-for")
  );
}

export async function POST(request: Request) {
  let viewerId = "batch:internal";

  if (isPublicEdgeRequest(request)) {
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

  const result = await runRerollBatchGenerate({ count, viewerId });
  return jsonPrivate(result);
}
