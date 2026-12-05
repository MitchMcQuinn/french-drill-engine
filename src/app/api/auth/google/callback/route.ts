import { resolveAppRole } from "@/db/repository";
import {
  ENCORE_OAUTH_STATE_COOKIE,
  decodeSignedPayload,
  exchangeGoogleCode,
  isGoogleAuthConfigured,
  mintGoogleSession,
  parseCookieHeader,
  publicOrigin,
  sessionCookieHeader,
} from "@/lib/google-session";

export const dynamic = "force-dynamic";

function redirectWithCookies(location: string, cookies: string[]): Response {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "private, no-store",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

export async function GET(request: Request) {
  const origin = publicOrigin(request);
  if (!isGoogleAuthConfigured()) {
    return Response.redirect(`${origin}/signin?error=oauth_off`, 302);
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const expected = parseCookieHeader(request.headers.get("cookie"), ENCORE_OAUTH_STATE_COOKIE);
  const stateOk = Boolean(state && expected && state === expected && decodeSignedPayload(state));
  if (!code || !stateOk) {
    return Response.redirect(`${origin}/signin?error=oauth`, 302);
  }

  try {
    const profile = await exchangeGoogleCode(origin, code);
    const role = resolveAppRole(profile.email);
    const session = mintGoogleSession(profile.email, profile.name);
    const next = role ? "/" : "/pending";
    return redirectWithCookies(`${origin}${next}`, [sessionCookieHeader(session)]);
  } catch {
    return Response.redirect(`${origin}/signin?error=oauth`, 302);
  }
}
