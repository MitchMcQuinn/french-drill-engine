import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  API_MAX_BODY_BYTES,
  API_MAX_LINE_CHARS,
  consumeRateLimit,
  readJsonBody,
  requireApiCaller,
  resetRateLimitStateForTests,
  viewerDataKey,
} from "@/lib/api-guard";

const API_DIR = path.resolve(process.cwd(), "src/app/api");

function routeSrc(rel: string) {
  return fs.readFileSync(path.join(API_DIR, rel), "utf8");
}

describe("API request guards", () => {
  afterEach(() => {
    resetRateLimitStateForTests();
  });

  it("rejects a caller with no identity when the app id is set", async () => {
    const previous = process.env.CURSOR_APP_ID;
    process.env.CURSOR_APP_ID = "app_test";
    try {
      const response = await requireApiCaller(new Request("http://localhost/api/config"), "test-unauth", {
        limit: 10,
        windowMs: 60_000,
      });
      expect(response).toBeInstanceOf(Response);
      expect((response as Response).status).toBe(401);
      expect((response as Response).headers.get("Cache-Control")).toBe("private, no-store");
    } finally {
      if (previous === undefined) delete process.env.CURSOR_APP_ID;
      else process.env.CURSOR_APP_ID = previous;
    }
  });

  it("rate-limits a caller after the cap", async () => {
    const spec = { limit: 3, windowMs: 60_000 };
    expect(consumeRateLimit("k", spec)).toBe(true);
    expect(consumeRateLimit("k", spec)).toBe(true);
    expect(consumeRateLimit("k", spec)).toBe(true);
    expect(consumeRateLimit("k", spec)).toBe(false);
  });

  it("rejects JSON bodies over the size cap", async () => {
    const tooBig = "x".repeat(API_MAX_BODY_BYTES + 1);
    const response = await readJsonBody(
      new Request("http://localhost/api/drill/grade", {
        method: "POST",
        headers: { "content-length": String(tooBig.length) },
        body: tooBig,
      })
    );
    expect(response.ok).toBe(false);
    if (response.ok) throw new Error("expected rejection");
    expect(response.response.status).toBe(413);
  });

  it("accepts an empty body as undefined", async () => {
    const result = await readJsonBody(
      new Request("http://localhost/api/drill/generate", { method: "POST", body: "" })
    );
    expect(result).toEqual({ ok: true, value: undefined });
  });
});

describe("API route wiring", () => {
  it("forwards unsigned page visits to Google sign-in", () => {
    const middleware = fs.readFileSync(path.resolve(process.cwd(), "src/middleware.ts"), "utf8");
    expect(middleware).toContain("shouldRedirectUnsignedToSignIn");
    expect(middleware).toContain('signIn.pathname = "/signin"');
    expect(middleware).toContain("ENCORE_SESSION_COOKIE");
  });

  it("requires a signed-in caller on every data and Gemini route", () => {
    const guarded = [
      "config/route.ts",
      "nodes/route.ts",
      "nodes/[nodeId]/route.ts",
      "lexicon/autotag/route.ts",
      "drill/generate/route.ts",
      "drill/replay/route.ts",
      "drill/preview/route.ts",
      "drill/report/route.ts",
      "drill/grade/route.ts",
      "analytics/route.ts",
      "analytics/coach/route.ts",
      "access/route.ts",
      "catalog/route.ts",
    ];
    for (const rel of guarded) {
      const src = routeSrc(rel);
      expect(src).toContain("requireApiCaller");
      expect(src).toContain("jsonPrivate");
      expect(src).toContain('export const dynamic = "force-dynamic"');
    }
    const health = routeSrc("health/route.ts");
    expect(health).not.toContain("requireApiCaller");
    expect(health).not.toContain("getEngineConfig");
    expect(health).toContain('{ status: "ok" }');
  });

  it("lets unsigned-in Google users file an access request", () => {
    const src = routeSrc("access/request/route.ts");
    expect(src).toContain("requireSessionCaller");
    expect(src).not.toContain("requireApiCaller");
    expect(routeSrc("access/review/route.ts")).toContain('requireRole(caller, "admin")');
  });

  it("keeps custom vocabulary on super admins while personal toggles stay open", () => {
    expect(routeSrc("config/route.ts")).not.toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("config/export/route.ts")).toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("nodes/route.ts")).toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("lexicon/autotag/route.ts")).toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("nodes/[nodeId]/route.ts")).toContain("updateViewerNodePrefs");
    expect(routeSrc("access/route.ts")).toContain('requireRole(caller, "admin")');
    expect(routeSrc("catalog/route.ts")).toContain('requireRole(caller, "admin")');
    expect(routeSrc("levels/route.ts")).toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("reports/route.ts")).toContain('requireRole(caller, "super_admin")');
    expect(routeSrc("nodes/[nodeId]/route.ts")).toContain("levelLocksConfigMenus");
  });

  it("caps Line 1 and Line 2 length on grade", () => {
    const src = routeSrc("drill/grade/route.ts");
    expect(src).toContain("API_MAX_LINE_CHARS");
    expect(src).toContain("viewerDataKey(caller)");
    expect(src).toContain("roleSkipsPracticeQuota(caller.role)");
    expect(src).toContain("fromReplay");
    expect(src).toContain("countsForStreak: !parsed.data.fromReplay");
    expect(API_MAX_LINE_CHARS).toBe(400);
  });

  it("lets admins skip the daily generate and grade caps", () => {
    const generate = routeSrc("drill/generate/route.ts");
    expect(generate).toContain("skipDailyQuota: roleSkipsPracticeQuota(caller.role)");
    const grade = routeSrc("drill/grade/route.ts");
    expect(grade).toContain("!roleSkipsPracticeQuota(caller.role) && !consumeDailyGrade");
    const guard = fs.readFileSync(path.resolve(process.cwd(), "src/lib/api-guard.ts"), "utf8");
    expect(guard).toContain("roleSkipsPracticeQuota(role)");
    expect(guard).toContain("consumeRateLimit");
  });

  it("scopes drill previews to the signed-in viewer's attempt", () => {
    const src = routeSrc("drill/preview/route.ts");
    expect(src).toContain("getDrillAttemptReportForViewer(viewerDataKey(caller)");
    expect(src).toContain("buildPracticeLogPreview");
    expect(src).toContain("API_RATE_LIMITS.drillPreview");
    expect(src).not.toContain("identity.email");
    expect(src).not.toContain("identity.sub");
  });

  it("scopes drill reports to the signed-in viewer's attempt and caps the note", () => {
    const src = routeSrc("drill/report/route.ts");
    expect(src).toContain("viewerDataKey(caller)");
    expect(src).toContain("getDrillAttemptReportForViewer(viewerId");
    expect(src).toContain("submitLearnerDrillReport");
    expect(src).toContain("API_MAX_REPORT_MESSAGE_CHARS");
    expect(src).toContain("API_RATE_LIMITS.drillReport");
    expect(src).toContain("callerEmail(caller)");
    expect(src).not.toContain("identity.email");
    expect(src).not.toContain("identity.sub");
  });

  it("resolves the identity helper's .js import in Next webpack", () => {
    const config = fs.readFileSync(path.resolve(process.cwd(), "next.config.mjs"), "utf8");
    expect(config).toContain("extensionAlias");
    expect(config).toContain('".js": [".ts", ".tsx", ".js"]');
  });

  it("scopes analytics to the signed-in viewer", () => {
    expect(routeSrc("analytics/route.ts")).toContain("getAnalyticsSummary(viewerDataKey(caller))");
    expect(routeSrc("analytics/coach/route.ts")).toContain(
      "getAnalyticsSummary(viewerDataKey(caller))"
    );
  });
});

describe("viewer data key", () => {
  it("includes stage so preview traffic stays off production rows", () => {
    const person = {
      verified: true as const,
      simulated: true,
      token: "",
      sub: "user:dev",
      email: "dev@example.com",
      emailVerified: true,
      name: "Dev Viewer",
      idp: { provider: "cursor" as const, sub: "user:dev" },
      stage: "production" as const,
      expiresAt: new Date(),
      claims: {},
      kind: "person" as const,
      userId: 0,
      appVisibility: "team" as const,
      teamId: 1,
      teamRole: "admin" as const,
    };
    expect(viewerDataKey(person)).toBe("production:user:dev");
    expect(viewerDataKey({ ...person, stage: "preview" })).toBe("preview:user:dev");
  });
});
