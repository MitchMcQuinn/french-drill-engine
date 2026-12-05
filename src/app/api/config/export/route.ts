import {
  listGateRerollsForExport,
  listSharedDrillsForExport,
} from "@/db/repository";
import {
  API_RATE_LIMITS,
  jsonPrivate,
  PRIVATE_NO_STORE,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";
import {
  buildConfigDataExport,
  configDataExportFilename,
} from "@/lib/config-data-export";
import { listCombinationBansForExport } from "@/lib/repo/combination-bans";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const caller = await requireApiCaller(
    request,
    "config-data-export",
    API_RATE_LIMITS.configDataExport
  );
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "super_admin");
  if (forbidden) return forbidden;

  try {
    const payload = buildConfigDataExport({
      shared_drills: listSharedDrillsForExport(),
      gate_rerolls: listGateRerollsForExport(),
      combination_bans: listCombinationBansForExport(),
    });
    const body = `${JSON.stringify(payload, null, 2)}\n`;
    const filename = configDataExportFilename(new Date(payload.exported_at));

    return new Response(body, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to export config data.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
