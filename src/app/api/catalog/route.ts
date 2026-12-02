import { listSharedCatalogItems } from "@/db/repository";
import {
  catalogFacets,
  filterCatalogItems,
  parseCatalogStatus,
  type CatalogFilters,
} from "@/lib/catalog-ux";
import { API_RATE_LIMITS, jsonPrivate, requireApiCaller, requireRole } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const caller = await requireApiCaller(request, "catalog-read", API_RATE_LIMITS.catalogRead);
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  const url = new URL(request.url);
  const filters: CatalogFilters = {
    q: url.searchParams.get("q") ?? "",
    verb: url.searchParams.get("verb") ?? "",
    tense: url.searchParams.get("tense") ?? "",
    clause: url.searchParams.get("clause") ?? "",
    frame: url.searchParams.get("frame") ?? "",
    status: parseCatalogStatus(url.searchParams.get("status")),
  };
  const all = listSharedCatalogItems();
  return jsonPrivate({
    items: filterCatalogItems(all, filters),
    facets: catalogFacets(all),
    total: all.length,
  });
}
