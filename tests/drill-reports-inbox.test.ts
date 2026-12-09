import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DrillAttemptReportRecord } from "@/db/repository";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const TEST_DB_PATH = path.resolve(process.cwd(), "data/test-drill-reports.db");

function sampleReport(): DrillAttemptReportRecord {
  return {
    id: "att_inbox_1",
    createdAt: "2026-12-09T12:00:00.000Z",
    userLine1: "Marie est arrivée.",
    userLine2: "Elle y est arrivée.",
    isCorrect: false,
    canonicalCorrection: "Marie est arrivée.",
    feedbackSummary: "Check participle agreement.",
    feedbackSummaryEn: "",
    errorNodes: [],
    roll: {
      verb: { lemma: "arriver" },
      tense_mood: { lemma: "Passé composé" },
      syntactic_frame: { lemma: "Intransitive" },
      clause_form: { lemma: "Déclarative" },
      subject: { lemma: "Marie" },
    } as RollResult,
    prompt: {
      line1_prompt: "Marie ______ à la gare.",
      line2_instruction: "Réécrivez.",
      expected_line1_canonical: "Marie est arrivée à la gare.",
      expected_line2_canonical: "Elle y est arrivée.",
    } as PromptRenderOutput,
  };
}

describe("drill reports inbox", () => {
  beforeAll(() => {
    process.env.DATABASE_URL = TEST_DB_PATH;
    delete process.env.DRILL_REPORT_GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
  });

  afterAll(() => {
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {
        /* ignore */
      }
    }
  });

  it("stores learner reports without requiring GitHub", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const {
      listDrillReports,
      setDrillReportStatus,
      submitLearnerDrillReport,
    } = await import("@/lib/repo/drill-reports");

    const filed = await submitLearnerDrillReport({
      report: sampleReport(),
      message: "The cloze blank looked odd.",
      reporterEmail: "classmate@example.com",
      viewerId: "production:google:classmate@example.com",
      fetchImpl: async () => {
        throw new Error("should not call GitHub without a token");
      },
    });

    expect(filed.filed).toBe(true);
    expect(filed.reportId).toMatch(/^drep_/);
    expect(filed.issueUrl).toBeUndefined();

    const open = listDrillReports({ status: "open" });
    expect(open.some((row) => row.id === filed.reportId)).toBe(true);
    const row = open.find((item) => item.id === filed.reportId)!;
    expect(row.message).toBe("The cloze blank looked odd.");
    expect(row.reporter_email).toBe("classmate@example.com");
    expect(row.verb).toBe("arriver");

    const resolved = setDrillReportStatus(filed.reportId, "resolved");
    expect(resolved?.status).toBe("resolved");
    expect(listDrillReports({ status: "open" }).some((item) => item.id === filed.reportId)).toBe(
      false
    );
  });

  it("wires the Reports inbox and removes the GitHub popup fallback", () => {
    const nav = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/NavShell.tsx"),
      "utf8"
    );
    expect(nav).toContain('href: "/reports"');
    const route = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/drill/report/route.ts"),
      "utf8"
    );
    expect(route).toContain("submitLearnerDrillReport");
    expect(route).not.toContain("publishDrillReportToGitHub");
    const preview = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/PracticeLogPreview.tsx"),
      "utf8"
    );
    expect(preview).not.toContain('window.open(payload.githubUrl');
    expect(preview).toContain("Report sent");
  });
});
