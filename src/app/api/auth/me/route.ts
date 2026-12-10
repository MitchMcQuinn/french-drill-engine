import { getAccessRequest, getAppUserLevelId, resolveAppRole } from "@/db/repository";
import { getLevelById } from "@/lib/repo/levels";
import { menuHrefsForRole } from "@/lib/access";
import { levelLocksConfigMenus } from "@/lib/levels-ux";
import { jsonPrivate, resolveRequestIdentity } from "@/lib/api-guard";
import { isGoogleAuthConfigured } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const googleConfigured = isGoogleAuthConfigured();
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) {
    return jsonPrivate({
      signedIn: false,
      allowed: false,
      googleConfigured,
    });
  }

  const role = identity.email ? resolveAppRole(identity.email) : null;
  const allowed = googleConfigured ? Boolean(role) : true;
  const effectiveRole = role ?? "super_admin";
  const levelId = identity.email ? getAppUserLevelId(identity.email) : null;
  const levelName = levelId ? getLevelById(levelId)?.name ?? null : null;
  const levelLocked = levelLocksConfigMenus(levelId);

  return jsonPrivate({
    signedIn: true,
    allowed,
    googleConfigured,
    email: identity.email,
    name: identity.name,
    role: allowed ? effectiveRole : null,
    levelId: allowed ? levelId : null,
    levelName: allowed ? levelName : null,
    levelLocked: allowed ? levelLocked : false,
    menu: allowed ? menuHrefsForRole(effectiveRole, { levelLocked }) : [],
    accessRequest: identity.email ? getAccessRequest(identity.email) : null,
  });
}
