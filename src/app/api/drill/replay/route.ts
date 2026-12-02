import { z } from "zod";
import { getDrillAttemptForViewer } from "@/db/repository";
import {
  API_MAX_ID_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";

export const dynamic = "force-dynamic";

const AttemptIdSchema = z.string().min(1).max(API_MAX_ID_CHARS);

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "drill-replay", API_RATE_LIMITS.drillReplay);
  if (caller instanceof Response) return caller;

  const attemptId = new URL(request.url).searchParams.get("attemptId") ?? "";
  const parsed = AttemptIdSchema.safeParse(attemptId);
  if (!parsed.success) {
    return jsonPrivate({ error: "Invalid attempt id" }, { status: 400 });
  }

  const attempt = getDrillAttemptForViewer(viewerDataKey(caller), parsed.data);
  if (!attempt) {
    return jsonPrivate({ error: "Exercise not found" }, { status: 404 });
  }

  return jsonPrivate({
    roll: attempt.roll,
    prompt: attempt.prompt,
    llm_provider: "replay",
  });
}
