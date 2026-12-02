import { z } from "zod";
import { getDrillAttemptReportForViewer } from "@/db/repository";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_MAX_REPORT_MESSAGE_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  callerEmail,
  requireApiCaller,
  viewerDataKey,
} from "@/lib/api-guard";
import { publishDrillReportToGitHub } from "@/lib/drill-report";

export const dynamic = "force-dynamic";

const ReportRequestSchema = z.object({
  attemptId: z.string().min(1).max(API_MAX_ID_CHARS),
  message: z.string().trim().min(1).max(API_MAX_REPORT_MESSAGE_CHARS),
});

export async function POST(request: Request) {
  const caller = await requireApiCaller(request, "drill-report", API_RATE_LIMITS.drillReport);
  if (caller instanceof Response) return caller;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = ReportRequestSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Write a short note about what went wrong." }, { status: 400 });
    }

    const report = getDrillAttemptReportForViewer(viewerDataKey(caller), parsed.data.attemptId);
    if (!report) {
      return jsonPrivate({ error: "Exercise not found" }, { status: 404 });
    }

    const published = await publishDrillReportToGitHub({
      report,
      message: parsed.data.message,
      reporterEmail: callerEmail(caller),
    });
    return jsonPrivate(published);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to file report.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
