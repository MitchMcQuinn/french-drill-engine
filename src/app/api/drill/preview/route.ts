import { z } from "zod";
import { getDrillAttemptReportForViewer } from "@/db/repository";
import {
  API_MAX_ID_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { buildPracticeLogPreview } from "@/lib/practice-log-preview";

export const dynamic = "force-dynamic";

const AttemptIdSchema = z.string().min(1).max(API_MAX_ID_CHARS);

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "drill-preview", API_RATE_LIMITS.drillPreview);
  if (caller instanceof Response) return caller;

  const attemptId = new URL(request.url).searchParams.get("attemptId") ?? "";
  const parsed = AttemptIdSchema.safeParse(attemptId);
  if (!parsed.success) {
    return jsonPrivate({ error: "Invalid attempt id" }, { status: 400 });
  }

  const report = getDrillAttemptReportForViewer(viewerDataKey(caller), parsed.data);
  if (!report) {
    return jsonPrivate({ error: "Exercise not found" }, { status: 404 });
  }

  return jsonPrivate(buildPracticeLogPreview(report));
}
