import { z } from "zod";
import { getAccessRequest, resolveAppRole, submitAccessRequest } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireSessionCaller,
} from "@/lib/api-guard";

export const dynamic = "force-dynamic";

const SubmitRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export async function GET(request: Request) {
  const caller = await requireSessionCaller(request, "access-request", API_RATE_LIMITS.accessRequest);
  if (caller instanceof Response) return caller;
  return jsonPrivate({
    request: caller.email ? getAccessRequest(caller.email) : null,
    alreadyAllowed: Boolean(caller.email && resolveAppRole(caller.email)),
  });
}

export async function POST(request: Request) {
  const caller = await requireSessionCaller(request, "access-request", API_RATE_LIMITS.accessRequest);
  if (caller instanceof Response) return caller;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = SubmitRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Enter your name." }, { status: 400 });
    }
    if (!caller.email) {
      return jsonPrivate({ error: "Sign in with Google first." }, { status: 401 });
    }
    const accessRequest = submitAccessRequest({
      email: caller.email,
      name: parsed.data.name,
    });
    return jsonPrivate({ request: accessRequest });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not submit that request.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
