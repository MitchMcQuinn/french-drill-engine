import { z } from "zod";
import { createNode, getAllNodesForViewerEmail } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_MAX_LEMMA_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  metadataFitsCap,
  readJsonBody,
  requireApiCaller,
  requireRole,
  viewerDataKey,
} from "@/lib/api-guard";
import { NODE_CATEGORIES, type NodeCategory } from "@/lib/types";

export const dynamic = "force-dynamic";

const CreateNodeSchema = z.object({
  node_id: z.string().min(1).max(API_MAX_ID_CHARS).optional(),
  category: z.enum(NODE_CATEGORIES),
  lemma: z.string().min(1).max(API_MAX_LEMMA_CHARS),
  metadata: z
    .record(z.string(), z.unknown())
    .default({})
    .refine(metadataFitsCap, "metadata too large"),
  enabled: z.boolean().optional(),
  static_weight: z.number().min(0).max(100).optional(),
  dynamic_weight: z.number().min(1).max(100).optional(),
});

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "nodes-read", API_RATE_LIMITS.nodesRead);
  if (caller instanceof Response) return caller;

  const { searchParams } = new URL(request.url);
  const categoryParam = searchParams.get("category");
  const viewerId = viewerDataKey(caller);

  if (categoryParam && NODE_CATEGORIES.includes(categoryParam as NodeCategory)) {
    const items = getAllNodesForViewerEmail(viewerId, caller.email, categoryParam as NodeCategory);
    return jsonPrivate({ nodes: items });
  }

  const items = getAllNodesForViewerEmail(viewerId, caller.email);
  return jsonPrivate({ nodes: items });
}

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "nodes-write", API_RATE_LIMITS.nodesWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = CreateNodeSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid node payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const created = createNode(parsed.data);
    return jsonPrivate({ node: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create node.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
