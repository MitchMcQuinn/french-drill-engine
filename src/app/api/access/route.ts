import { z } from "zod";
import { listAccessRequests, listAppUsers, removeAppUser, upsertAppUser } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_MAX_LEMMA_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";
import { APP_ROLES } from "@/lib/access";
import { listLevels } from "@/lib/repo/levels";

export const dynamic = "force-dynamic";

const UpsertUserSchema = z.object({
  email: z.string().trim().email().max(API_MAX_LEMMA_CHARS),
  role: z.enum(APP_ROLES),
  name: z.string().trim().max(120).optional(),
  levelId: z.string().trim().max(API_MAX_ID_CHARS).nullable().optional(),
});

const DeleteUserSchema = z.object({
  email: z.string().trim().email().max(API_MAX_LEMMA_CHARS),
});

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "access-read", API_RATE_LIMITS.accessRead);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;
  return jsonPrivate({
    users: listAppUsers(),
    requests: listAccessRequests(),
    levels: listLevels().map((level) => ({ id: level.id, name: level.name })),
  });
}

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "access-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = UpsertUserSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Enter a valid email and role." }, { status: 400 });
    }
    const user = upsertAppUser({
      actorRole: caller.role,
      email: parsed.data.email,
      role: parsed.data.role,
      name: parsed.data.name,
      levelId: parsed.data.levelId,
    });
    return jsonPrivate({ user });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update allow list.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const caller = await requireApiCaller(request, "access-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = DeleteUserSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Enter a valid email." }, { status: 400 });
    }
    const removed = removeAppUser({ actorRole: caller.role, email: parsed.data.email });
    if (!removed) return jsonPrivate({ error: "Account not found." }, { status: 404 });
    return jsonPrivate({ deleted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to remove account.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
