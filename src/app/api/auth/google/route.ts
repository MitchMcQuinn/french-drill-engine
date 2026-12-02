import { randomBytes } from "crypto";
import {
  encodeSignedPayload,
  googleAuthorizationUrl,
  isGoogleAuthConfigured,
  oauthStateCookieHeader,
  publicOrigin,
} from "@/lib/google-session";
import { jsonPrivate } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isGoogleAuthConfigured()) {
    return jsonPrivate({ error: "Google sign-in is not configured." }, { status: 503 });
  }
  const state = encodeSignedPayload({ n: randomBytes(16).toString("hex"), t: Date.now() });
  const location = googleAuthorizationUrl(publicOrigin(request), state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Set-Cookie": oauthStateCookieHeader(state),
      "Cache-Control": "private, no-store",
    },
  });
}
