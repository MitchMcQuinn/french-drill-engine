import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  callerEmail,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";
import {
  SYSTEM_COMBINATION_BANS,
  combinationBanLabel,
} from "@/lib/combination-bans";
import {
  createCombinationBan,
  deleteCombinationBan,
  listCombinationBans,
  updateCombinationBan,
} from "@/lib/repo/combination-bans";

export const dynamic = "force-dynamic";

const CreateBanSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("clause_tense"),
    clause_code: z.string().min(1).max(64),
    tense_code: z.string().min(1).max(64),
    notes: z.string().max(500).optional(),
    active: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("clause_verb"),
    clause_code: z.string().min(1).max(64),
    verb_node_id: z.string().min(1).max(80),
    verb: z.string().max(120).optional(),
    notes: z.string().max(500).optional(),
    active: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("verb_noun_frame"),
    verb_node_id: z.string().min(1).max(80),
    verb: z.string().max(120).optional(),
    noun_node_id: z.string().min(1).max(80),
    noun: z.string().max(120).optional(),
    frame_code: z.string().max(64).nullable().optional(),
    notes: z.string().max(500).optional(),
    active: z.boolean().optional(),
  }),
]);

const PatchBanSchema = z.object({
  id: z.string().min(1).max(80),
  notes: z.string().max(500).optional(),
  active: z.boolean().optional(),
  clause_code: z.string().min(1).max(64).optional(),
  tense_code: z.string().min(1).max(64).optional(),
  frame_code: z.string().max(64).nullable().optional(),
  verb_node_id: z.string().min(1).max(80).optional(),
  verb: z.string().max(120).optional(),
  noun_node_id: z.string().min(1).max(80).optional(),
  noun: z.string().max(120).optional(),
});

const DeleteBanSchema = z.object({
  id: z.string().min(1).max(80),
});

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "bans-read", API_RATE_LIMITS.bansRead);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  const manual = listCombinationBans({ limit: 300 }).map((ban) => ({
    ...ban,
    label: combinationBanLabel(ban),
    source: "manual" as const,
  }));

  return jsonPrivate({
    system: SYSTEM_COMBINATION_BANS,
    manual,
  });
}

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "bans-write", API_RATE_LIMITS.bansWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = CreateBanSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid ban", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const created = createCombinationBan({
      ...parsed.data,
      created_by: callerEmail(caller),
    });
    return jsonPrivate(
      { ban: { ...created, label: combinationBanLabel(created), source: "manual" } },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create ban.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const caller = await requireApiCaller(request, "bans-write", API_RATE_LIMITS.bansWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = PatchBanSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid ban update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { id, ...patch } = parsed.data;
    const updated = updateCombinationBan(id, patch);
    if (!updated) {
      return jsonPrivate({ error: "Ban not found" }, { status: 404 });
    }
    return jsonPrivate({
      ban: { ...updated, label: combinationBanLabel(updated), source: "manual" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update ban.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const caller = await requireApiCaller(request, "bans-write", API_RATE_LIMITS.bansWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = DeleteBanSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid ban delete", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const deleted = deleteCombinationBan(parsed.data.id);
    if (!deleted) {
      return jsonPrivate({ error: "Ban not found" }, { status: 404 });
    }
    return jsonPrivate({ ok: true, id: parsed.data.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete ban.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
