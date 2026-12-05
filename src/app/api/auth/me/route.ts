import { getAccessRequest, resolveAppRole } from "@/db/repository";
import { menuHrefsForRole } from "@/lib/access";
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

  return jsonPrivate({
    signedIn: true,
    allowed,
    googleConfigured,
    email: identity.email,
    name: identity.name,
    role: allowed ? effectiveRole : null,
    menu: allowed ? menuHrefsForRole(effectiveRole) : [],
    accessRequest: identity.email ? getAccessRequest(identity.email) : null,
  });
}
