import { NextResponse } from "next/server";
import { requireIdentity, type VerifiedIdentity } from "../../cursor/identity";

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
} as const;

const buckets = new Map<string, number[]>();

export function jsonPrivate(data: unknown, init?: { status?: number }) {
  return NextResponse.json(data, {
    status: init?.status,
    headers: PRIVATE_NO_STORE,
  });
}

/** Keep preview traffic out of production rows. Never parse `sub`. */
export function viewerDataKey(identity: VerifiedIdentity): string {
  return `${identity.stage}:${identity.sub}`;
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

export async function requireApiCaller(
  request: Request,
  route: string,
  spec: ApiRateSpec
): Promise<VerifiedIdentity | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) {
    return withPrivateCache(identity);
  }
  if (!consumeRateLimit(`${viewerDataKey(identity)}:${route}`, spec)) {
    return jsonPrivate({ error: "Too many requests" }, { status: 429 });
  }
  return identity;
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
