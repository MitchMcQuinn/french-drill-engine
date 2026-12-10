import { z } from "zod";
import { reviewAccessRequest } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_MAX_LEMMA_CHARS,
  API_RATE_LIMITS,
  callerEmail,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";

export const dynamic = "force-dynamic";

const ReviewSchema = z.object({
  email: z.string().trim().email().max(API_MAX_LEMMA_CHARS),
  action: z.enum(["approve", "deny"]),
  levelId: z.string().trim().max(API_MAX_ID_CHARS).nullable().optional(),
});

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "access-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = ReviewSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Choose a request to approve or deny." }, { status: 400 });
    }
    const accessRequest = reviewAccessRequest({
      actorRole: caller.role,
      actorEmail: callerEmail(caller),
      email: parsed.data.email,
      action: parsed.data.action,
      levelId: parsed.data.levelId,
    });
    return jsonPrivate({ request: accessRequest });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not review that request.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
