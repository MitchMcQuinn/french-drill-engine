import { z } from "zod";
import {
  API_MAX_BODY_BYTES,
  API_MAX_ID_CHARS,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";
import {
  DRILL_REPORT_STATUSES,
  getDrillReportById,
  listDrillReports,
  setDrillReportStatus,
} from "@/lib/repo/drill-reports";

export const dynamic = "force-dynamic";

const PatchSchema = z.object({
  id: z.string().min(1).max(API_MAX_ID_CHARS),
  status: z.enum(DRILL_REPORT_STATUSES),
});

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "reports-read", API_RATE_LIMITS.accessRead);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (id) {
    const report = getDrillReportById(id);
    if (!report) return jsonPrivate({ error: "Report not found." }, { status: 404 });
    return jsonPrivate({ report });
  }

  const statusParam = searchParams.get("status") ?? "open";
  const status =
    statusParam === "all" || DRILL_REPORT_STATUSES.includes(statusParam as "open" | "resolved")
      ? (statusParam as "open" | "resolved" | "all")
      : "open";
  return jsonPrivate({ reports: listDrillReports({ status, limit: 150 }) });
}

export async function PATCH(request: Request) {
  const caller = await requireApiCaller(request, "reports-write", API_RATE_LIMITS.accessWrite);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = PatchSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate({ error: "Choose a report and status." }, { status: 400 });
    }
    const report = setDrillReportStatus(parsed.data.id, parsed.data.status);
    if (!report) return jsonPrivate({ error: "Report not found." }, { status: 404 });
    return jsonPrivate({ report });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update report.";
    return jsonPrivate({ error: message }, { status: 400 });
  }
}
