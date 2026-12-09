import { z } from "zod";
import { getAllNodesForViewer } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_MAX_LEMMA_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
  viewerDataKey,
} from "@/lib/api-guard";
import { isLevelConfigCategory } from "@/lib/levels-ux";
import {
  createLevel,
  deleteLevel,
  getLevelById,
  listLevels,
  renameLevel,
  replaceLevelNodes,
  setLevelNodeEnabled,
} from "@/lib/repo/levels";

export const dynamic = "force-dynamic";

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(API_MAX_LEMMA_CHARS),
  /** Optional explicit snapshot; otherwise uses the super admin's current toggles. */
  node_enabled: z
    .array(
      z.object({
        node_id: z.string().min(1).max(API_MAX_ID_CHARS),
        enabled: z.boolean(),
      })
    )
    .optional(),
});

const PatchSchema = z.object({
  id: z.string().min(1).max(API_MAX_ID_CHARS),
  name: z.string().trim().min(1).max(API_MAX_LEMMA_CHARS).optional(),
  node_id: z.string().min(1).max(API_MAX_ID_CHARS).optional(),
  enabled: z.boolean().optional(),
  node_enabled: z
    .array(
      z.object({
        node_id: z.string().min(1).max(API_MAX_ID_CHARS),
        enabled: z.boolean(),
      })
    )
    .optional(),
});

const DeleteSchema = z.object({
  id: z.string().min(1).max(API_MAX_ID_CHARS),
});

function snapshotFromViewer(viewerId: string) {
  return getAllNodesForViewer(viewerId)
    .filter((node) => isLevelConfigCategory(node.category))
    .map((node) => ({ node_id: node.node_id, enabled: Boolean(node.config.enabled) }));
}

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "levels-read", API_RATE_LIMITS.accessRead);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (id) {
    const level = getLevelById(id);
    if (!level) return jsonPrivate({ error: "Level not found." }, { status: 404 });
    return jsonPrivate({ level });
  }
  return jsonPrivate({ levels: listLevels() });
}

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "levels-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES * 4);
    if (!body.ok) return body.response;
    const parsed = CreateSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Enter a level name." }, { status: 400 });
    }
    const node_enabled =
      parsed.data.node_enabled ?? snapshotFromViewer(viewerDataKey(caller));
    const level = createLevel({ name: parsed.data.name, node_enabled });
    return jsonPrivate({ level }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create level.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const caller = await requireApiCaller(request, "levels-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES * 4);
    if (!body.ok) return body.response;
    const parsed = PatchSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Invalid level update." }, { status: 400 });
    }
    let level = getLevelById(parsed.data.id);
    if (!level) return jsonPrivate({ error: "Level not found." }, { status: 404 });

    if (parsed.data.name !== undefined) {
      level = renameLevel(parsed.data.id, parsed.data.name);
    }
    if (parsed.data.node_enabled) {
      level = replaceLevelNodes(parsed.data.id, parsed.data.node_enabled);
    } else if (parsed.data.node_id !== undefined && parsed.data.enabled !== undefined) {
      level = setLevelNodeEnabled(parsed.data.id, parsed.data.node_id, parsed.data.enabled);
    }
    return jsonPrivate({ level });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update level.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const caller = await requireApiCaller(request, "levels-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = DeleteSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Choose a level to delete." }, { status: 400 });
    }
    const deleted = deleteLevel(parsed.data.id);
    if (!deleted) return jsonPrivate({ error: "Level not found." }, { status: 404 });
    return jsonPrivate({ deleted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete level.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
