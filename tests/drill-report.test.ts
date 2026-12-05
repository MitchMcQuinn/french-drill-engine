import { afterEach, describe, expect, it } from "vitest";
import type { DrillAttemptReportRecord } from "@/db/repository";
import {
  DEFAULT_DRILL_REPORT_GITHUB_REPO,
  DRILL_REPORT_MARKER,
  DRILL_REPORT_TITLE_PREFIX,
  drillReportBody,
  drillReportNewIssueUrl,
  drillReportTitle,
  publishDrillReportToGitHub,
} from "@/lib/drill-report";
import type { PromptRenderOutput, RollResult } from "@/lib/types";

const ENV_KEYS = [
  "GITHUB_TOKEN",
  "DRILL_REPORT_GITHUB_TOKEN",
  "DRILL_REPORT_GITHUB_REPO",
] as const;

const previousEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = previousEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function sampleReport(): DrillAttemptReportRecord {
  return {
    id: "att_report_1",
    createdAt: "2026-12-02T06:00:00.000Z",
    userLine1: "Rentrons l'ordinateur à la maison!",
    userLine2: "",
    isCorrect: false,
    canonicalCorrection: "Rentrons l'ordinateur à la maison!",
    feedbackSummary: "The conjugated answer still needs the expected form.",
    feedbackSummaryEn: "",
    errorNodes: ["verb_rentrer"],
    roll: {
      verb: { lemma: "rentrer" },
      tense_mood: { lemma: "Impératif présent" },
      syntactic_frame: { lemma: "Transitive" },
      clause_form: { lemma: "Impérative" },
      subject: { lemma: "nous" },
    } as RollResult,
    prompt: {
      line1_prompt: "(nous) ______ l'ordinateur à la maison!",
      line2_instruction: "Réécrivez la phrase avec un pronom.",
      expected_line1_canonical: "Rentrons l'ordinateur à la maison!",
      expected_line2_canonical: "Rentrons-le à la maison!",
    } as PromptRenderOutput,
  };
}

describe("drill report GitHub payload", () => {
  it("titles issues so later reviews can search Drill report:", () => {
    expect(drillReportTitle(sampleReport())).toBe(
      `${DRILL_REPORT_TITLE_PREFIX} rentrer · Impératif présent`
    );
  });

  it("packs the learner note and drill facts without viewer identity", () => {
    const body = drillReportBody(sampleReport(), "The cloze never said the subject was nous.");
    expect(body).toContain(`<!-- ${DRILL_REPORT_MARKER} -->`);
    expect(body).toContain("The cloze never said the subject was nous.");
    expect(body).toContain("(nous) ______ l'ordinateur à la maison!");
    expect(body).toContain("Rentrons l'ordinateur à la maison!  →  Rentrons-le à la maison!");
    expect(body).toContain("Impératif présent");
    expect(body).toContain("att_report_1");
    expect(body).not.toMatch(/viewer|email|user:dev|@/i);
  });

  it("attaches the reporter Google email when provided", () => {
    const body = drillReportBody(sampleReport(), "Broken cloze.", {
      reporterEmail: "ada@example.com",
    });
    expect(body).toContain("ada@example.com");
  });

  it("builds a prefilled GitHub new-issue URL when no write token is set", async () => {
    delete process.env.GITHUB_TOKEN;
    delete process.env.DRILL_REPORT_GITHUB_TOKEN;
    delete process.env.DRILL_REPORT_GITHUB_REPO;
    const url = drillReportNewIssueUrl(sampleReport(), "Expected answer looks wrong.");
    expect(url.startsWith(`https://github.com/${DEFAULT_DRILL_REPORT_GITHUB_REPO}/issues/new?`)).toBe(
      true
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get("title")).toBe(
      `${DRILL_REPORT_TITLE_PREFIX} rentrer · Impératif présent`
    );
    expect(parsed.searchParams.get("body")).toContain("Expected answer looks wrong.");

    const published = await publishDrillReportToGitHub({
      report: sampleReport(),
      message: "Expected answer looks wrong.",
      fetchImpl: async () => {
        throw new Error("GitHub API should not be called without a token");
      },
    });
    expect(published).toEqual({ githubUrl: url });
  });

  it("creates a GitHub issue when a write token is present", async () => {
    process.env.DRILL_REPORT_GITHUB_TOKEN = "test-token";
    delete process.env.GITHUB_TOKEN;
    const captured: { url?: string; auth?: string | null; body?: unknown } = {};
    const published = await publishDrillReportToGitHub({
      report: sampleReport(),
      message: "Table was empty.",
      fetchImpl: async (input, init) => {
        captured.url = String(input);
        captured.auth = new Headers(init?.headers).get("Authorization");
        captured.body = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            html_url: "https://github.com/MitchMcQuinn/french-drill-engine/issues/99",
            number: 99,
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      },
    });
    expect(published).toEqual({
      issueUrl: "https://github.com/MitchMcQuinn/french-drill-engine/issues/99",
      issueNumber: 99,
    });
    expect(captured.url).toBe(
      `https://api.github.com/repos/${DEFAULT_DRILL_REPORT_GITHUB_REPO}/issues`
    );
    expect(captured.auth).toBe("Bearer test-token");
    expect(captured.body).toMatchObject({
      title: `${DRILL_REPORT_TITLE_PREFIX} rentrer · Impératif présent`,
    });
    expect(JSON.stringify(captured.body)).not.toContain("test-token");
  });

  it("falls back to the new-issue URL if GitHub rejects the API write", async () => {
    process.env.GITHUB_TOKEN = "bad-token";
    const published = await publishDrillReportToGitHub({
      report: sampleReport(),
      message: "Still wrong.",
      fetchImpl: async () => new Response("nope", { status: 403 }),
    });
    expect("githubUrl" in published).toBe(true);
    if ("githubUrl" in published) {
      expect(published.githubUrl).toContain("/issues/new?");
    }
  });
});
