import { NextResponse } from "next/server";
import { requireIdentity, type PersonIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { roleAtLeast, roleSkipsPracticeQuota, type AppRole } from "@/lib/access";
import { resolveAppRole } from "@/db/repository";
import {
  ENCORE_SESSION_COOKIE,
  isGoogleAuthConfigured,
  parseCookieHeader,
  readGoogleSession,
  type GoogleSession,
} from "@/lib/google-session";

export const API_MAX_BODY_BYTES = 24 * 1024;
export const API_MAX_LINE_CHARS = 400;
export const API_MAX_REPORT_MESSAGE_CHARS = 1000;
export const API_MAX_LEMMA_CHARS = 120;
export const API_MAX_ID_CHARS = 80;
export const API_MAX_WORD_CHARS = 80;
export const API_MAX_METADATA_BYTES = 4 * 1024;

export const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" } as const;

export type ApiRateSpec = { limit: number; windowMs: number };

export const API_RATE_LIMITS = {
  drillGenerate: { limit: 20, windowMs: 60_000 },
  drillReplay: { limit: 20, windowMs: 60_000 },
  drillPreview: { limit: 30, windowMs: 60_000 },
  drillGrade: { limit: 30, windowMs: 60_000 },
  autotag: { limit: 10, windowMs: 60_000 },
  coach: { limit: 10, windowMs: 60_000 },
  configWrite: { limit: 20, windowMs: 60_000 },
  configRead: { limit: 60, windowMs: 60_000 },
  nodesWrite: { limit: 30, windowMs: 60_000 },
  nodesRead: { limit: 60, windowMs: 60_000 },
  analyticsRead: { limit: 60, windowMs: 60_000 },
  drillReport: { limit: 8, windowMs: 60_000 },
  accessRead: { limit: 60, windowMs: 60_000 },
  accessWrite: { limit: 20, windowMs: 60_000 },
  catalogRead: { limit: 60, windowMs: 60_000 },
  rerollCatalogRead: { limit: 60, windowMs: 60_000 },
  rerollCatalogWrite: { limit: 20, windowMs: 60_000 },
  rerollBatch: { limit: 4, windowMs: 60_000 },
  accessRequest: { limit: 8, windowMs: 60_000 },
  bansRead: { limit: 60, windowMs: 60_000 },
  bansWrite: { limit: 30, windowMs: 60_000 },
  configDataExport: { limit: 6, windowMs: 60_000 },
} as const;

const buckets = new Map<string, number[]>();

export function jsonPrivate(data: unknown, init?: { status?: number }) {
  return NextResponse.json(data, {
    status: init?.status,
    headers: PRIVATE_NO_STORE,
  });
}

export type ApiCaller = VerifiedIdentity & { role: AppRole };

/** Keep preview traffic out of production rows. Never parse `sub`. */
export function viewerDataKey(identity: VerifiedIdentity): string {
  return `${identity.stage}:${identity.sub}`;
}

export function callerEmail(caller: ApiCaller): string {
  return caller.email.trim().toLowerCase();
}

function googlePersonIdentity(session: GoogleSession): PersonIdentity {
  return {
    verified: true,
    simulated: false,
    token: "",
    sub: `google:${session.email}`,
    email: session.email,
    emailVerified: true,
    name: session.name,
    idp: { provider: "cursor", sub: `google:${session.email}` },
    stage: "production",
    expiresAt: new Date(session.exp * 1000),
    claims: {},
    kind: "person",
    userId: 0,
    appVisibility: "private",
  };
}

export async function resolveRequestIdentity(
  request: Request
): Promise<VerifiedIdentity | Response> {
  if (isGoogleAuthConfigured()) {
    const token = parseCookieHeader(request.headers.get("cookie"), ENCORE_SESSION_COOKIE);
    const session = readGoogleSession(token);
    if (session) return googlePersonIdentity(session);
    if (process.env.NODE_ENV === "production") {
      return jsonPrivate({ error: "Sign in with Google to continue." }, { status: 401 });
    }
  }
  return requireIdentity(request);
}

export function requireRole(caller: ApiCaller, minimum: AppRole): Response | null {
  if (roleAtLeast(caller.role, minimum)) return null;
  return jsonPrivate({ error: "Forbidden" }, { status: 403 });
}

export function consumeRateLimit(
  key: string,
  spec: ApiRateSpec,
  now = Date.now()
): boolean {
  const stamps = (buckets.get(key) ?? []).filter((t) => now - t < spec.windowMs);
  if (stamps.length >= spec.limit) {
    buckets.set(key, stamps);
    return false;
  }
  stamps.push(now);
  buckets.set(key, stamps);
  return true;
}

export function resetRateLimitStateForTests() {
  buckets.clear();
}

function withPrivateCache(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function requireSessionCaller(
  request: Request,
  route: string,
  spec: ApiRateSpec
): Promise<VerifiedIdentity | Response> {
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) {
    return withPrivateCache(identity);
  }
  if (!consumeRateLimit(`${viewerDataKey(identity)}:${route}`, spec)) {
    return jsonPrivate({ error: "Too many requests" }, { status: 429 });
  }
  return identity;
}

export async function requireApiCaller(
  request: Request,
  route: string,
  spec: ApiRateSpec
): Promise<ApiCaller | Response> {
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) {
    return withPrivateCache(identity);
  }

  const resolved = identity.email ? resolveAppRole(identity.email) : null;
  if (isGoogleAuthConfigured() && !resolved) {
    return jsonPrivate(
      { error: "This Google account is not on the allow list." },
      { status: 403 }
    );
  }
  const role: AppRole = resolved ?? "super_admin";
  if (!roleSkipsPracticeQuota(role)) {
    if (!consumeRateLimit(`${viewerDataKey(identity)}:${route}`, spec)) {
      return jsonPrivate({ error: "Too many requests" }, { status: 429 });
    }
  }
  return { ...identity, role };
}

export async function readJsonBody(
  request: Request,
  maxBytes = API_MAX_BODY_BYTES
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const n = Number(contentLength);
    if (Number.isFinite(n) && n > maxBytes) {
      return { ok: false, response: jsonPrivate({ error: "Payload too large" }, { status: 413 }) };
    }
  }

  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { ok: false, response: jsonPrivate({ error: "Payload too large" }, { status: 413 }) };
  }
  if (buf.byteLength === 0) {
    return { ok: true, value: undefined };
  }

  try {
    const text = new TextDecoder().decode(buf);
    if (!text.trim()) return { ok: true, value: undefined };
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: jsonPrivate({ error: "Invalid JSON" }, { status: 400 }) };
  }
}

export function metadataFitsCap(value: Record<string, unknown>): boolean {
  try {
    return JSON.stringify(value).length <= API_MAX_METADATA_BYTES;
  } catch {
    return false;
  }
}
