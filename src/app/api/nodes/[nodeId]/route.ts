import { z } from "zod";
import {
  deleteNode,
  getAppUserLevelId,
  updateNode,
  updateViewerNodePrefs,
} from "@/db/repository";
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
import { levelLocksConfigMenus } from "@/lib/levels-ux";

export const dynamic = "force-dynamic";

const PatchNodeSchema = z.object({
  lemma: z.string().min(1).max(API_MAX_LEMMA_CHARS).optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .optional()
    .refine((value) => value === undefined || metadataFitsCap(value), "metadata too large"),
  enabled: z.boolean().optional(),
  static_weight: z.number().min(0).max(100).optional(),
  dynamic_weight: z.number().min(1).max(100).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ nodeId: string }> }
) {
  const caller = await requireApiCaller(request, "nodes-write", API_RATE_LIMITS.nodesWrite);
  if (caller instanceof Response) return caller;

  try {
    const { nodeId } = await context.params;
    if (!nodeId || nodeId.length > API_MAX_ID_CHARS) {
      return jsonPrivate({ error: "Node not found" }, { status: 404 });
    }
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = PatchNodeSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid node update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const catalogPatch = {
      lemma: parsed.data.lemma,
      metadata: parsed.data.metadata,
    };
    if (catalogPatch.lemma !== undefined || catalogPatch.metadata !== undefined) {
      const forbidden = requireRole(caller, "super_admin");
      if (forbidden) return forbidden;
      const updated = updateNode(nodeId, catalogPatch);
      if (!updated) {
        return jsonPrivate({ error: "Node not found" }, { status: 404 });
      }
    }

    const levelId = caller.email ? getAppUserLevelId(caller.email) : null;
    if (levelLocksConfigMenus(levelId) && parsed.data.enabled !== undefined) {
      return jsonPrivate(
        { error: "Your level locks Grammar and Lexicon. Ask a super admin to change it." },
        { status: 403 }
      );
    }

    const updated = updateViewerNodePrefs(viewerDataKey(caller), nodeId, {
      enabled: parsed.data.enabled,
      static_weight: parsed.data.static_weight,
      dynamic_weight: parsed.data.dynamic_weight,
    });
    if (!updated) {
      return jsonPrivate({ error: "Node not found" }, { status: 404 });
    }

    return jsonPrivate({ node: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update node.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ nodeId: string }> }
) {
  const caller = await requireApiCaller(request, "nodes-write", API_RATE_LIMITS.nodesWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  const { nodeId } = await context.params;
  if (!nodeId || nodeId.length > API_MAX_ID_CHARS) {
    return jsonPrivate({ error: "Node not found" }, { status: 404 });
  }
  const deleted = deleteNode(nodeId);
  if (!deleted) {
    return jsonPrivate({ error: "Node not found" }, { status: 404 });
  }
  return jsonPrivate({ deleted: true, node_id: nodeId });
}
