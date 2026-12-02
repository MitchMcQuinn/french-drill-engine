import { createHmac, timingSafeEqual } from "crypto";

export const ENCORE_SESSION_COOKIE = "encore_session";
export const ENCORE_OAUTH_STATE_COOKIE = "encore_oauth_state";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30;

export interface GoogleSession {
  email: string;
  name: string;
  exp: number;
}

export function isGoogleAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.SESSION_SECRET?.trim()
  );
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  return secret;
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromB64url(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  return Buffer.from(padded, "base64");
}

function sign(payload: string): string {
  return b64url(createHmac("sha256", sessionSecret()).update(payload).digest());
}

function signaturesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function encodeSignedPayload(value: object): string {
  const payload = b64url(JSON.stringify(value));
  return `${payload}.${sign(payload)}`;
}

export function decodeSignedPayload<T>(token: string): T | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!signaturesMatch(sign(payload), sig)) return null;
  try {
    return JSON.parse(fromB64url(payload).toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function mintGoogleSession(email: string, name: string, now = Date.now()): string {
  const session: GoogleSession = {
    email: email.trim().toLowerCase(),
    name: name.trim(),
    exp: Math.floor(now / 1000) + SESSION_MAX_AGE_SEC,
  };
  return encodeSignedPayload(session);
}

export function readGoogleSession(token: string | undefined, now = Date.now()): GoogleSession | null {
  if (!token) return null;
  const session = decodeSignedPayload<GoogleSession>(token);
  if (!session?.email || !session.exp) return null;
  if (session.exp * 1000 < now) return null;
  return session;
}

export function sessionCookieHeader(token: string, maxAge = SESSION_MAX_AGE_SEC): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${ENCORE_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${ENCORE_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function oauthStateCookieHeader(state: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${ENCORE_OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`;
}

export function parseCookieHeader(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) return rest.join("=");
  }
  return undefined;
}

export function publicOrigin(request: Request): string {
  const configured = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

export function googleAuthorizationUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(
  origin: string,
  code: string
): Promise<{ email: string; name: string; emailVerified: boolean }> {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    redirect_uri: `${origin}/api/auth/google/callback`,
    grant_type: "authorization_code",
  });
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!tokenRes.ok) {
    throw new Error("Google token exchange failed");
  }
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) throw new Error("Google token missing");

  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!userRes.ok) throw new Error("Google userinfo failed");
  const profile = (await userRes.json()) as {
    email?: string;
    name?: string;
    verified_email?: boolean;
  };
  const email = profile.email?.trim().toLowerCase() ?? "";
  if (!email) throw new Error("Google account has no email");
  return {
    email,
    name: profile.name?.trim() || email,
    emailVerified: Boolean(profile.verified_email),
  };
}
