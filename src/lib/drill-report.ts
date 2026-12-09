import type { DrillAttemptReportRecord } from "@/db/repository";
import { formatCanonicalSentences } from "@/lib/canonical-sentences";

export const DRILL_REPORT_TITLE_PREFIX = "Drill report:";
export const DRILL_REPORT_MARKER = "encore-drill-report";
export const DEFAULT_DRILL_REPORT_GITHUB_REPO = "MitchMcQuinn/french-drill-engine";
export const DRILL_REPORT_GITHUB_URL_BODY_MAX = 3500;

export function drillReportGithubRepo(): string {
  const raw = process.env.DRILL_REPORT_GITHUB_REPO?.trim();
  return raw && raw.includes("/") ? raw : DEFAULT_DRILL_REPORT_GITHUB_REPO;
}

export function drillReportGithubToken(): string | null {
  const token =
    process.env.DRILL_REPORT_GITHUB_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim() || "";
  return token.length > 0 ? token : null;
}

export function drillReportTitle(report: Pick<DrillAttemptReportRecord, "roll">): string {
  const verb = report.roll.verb?.lemma?.trim() || "drill";
  const tense = report.roll.tense_mood?.lemma?.trim() || "unknown tense";
  return `${DRILL_REPORT_TITLE_PREFIX} ${verb} · ${tense}`;
}

function line(label: string, value: string | null | undefined): string {
  const text = (value ?? "").trim() || "—";
  return `- ${label}: ${text}`;
}

export function drillReportBody(
  report: DrillAttemptReportRecord,
  message: string,
  options?: { compact?: boolean; reporterEmail?: string }
): string {
  const roll = report.roll;
  const prompt = report.prompt;
  const note = message.trim() || "(no message)";
  const subject = roll.subject?.lemma?.replace(/\s*\(impersonnel\)\s*/gi, "").trim() || "—";
  const parts = [
    `<!-- ${DRILL_REPORT_MARKER} -->`,
    "## Learner note",
    note,
    "",
    "## Drill",
    line("Reporter", options?.reporterEmail?.trim() || "—"),
    line("Attempt", report.id),
    line("When", report.createdAt),
    line("Result", report.isCorrect ? "PASS" : "FIX"),
    line("Verb", roll.verb?.lemma),
    line("Tense", roll.tense_mood?.lemma),
    line("Frame", roll.syntactic_frame?.lemma),
    line("Clause", roll.clause_form?.lemma),
    line("Subject", subject),
    line("Cloze", prompt.line1_prompt),
    line("Rewrite instruction", prompt.line2_instruction),
    line("Yours", `${report.userLine1 || "—"} → ${report.userLine2 || "—"}`),
    line(
      "Expected",
      formatCanonicalSentences(
        prompt.expected_line1_canonical ?? "",
        prompt.expected_line2_canonical ?? ""
      )
    ),
    line("Feedback", report.feedbackSummary),
  ];
  if (!options?.compact && report.errorNodes.length > 0) {
    parts.push(line("Error tags", report.errorNodes.join(", ")));
  }
  return parts.join("\n");
}

export function drillReportNewIssueUrl(
  report: DrillAttemptReportRecord,
  message: string,
  reporterEmail?: string
): string {
  let body = drillReportBody(report, message, { compact: true, reporterEmail });
  if (body.length > DRILL_REPORT_GITHUB_URL_BODY_MAX) {
    body = `${body.slice(0, DRILL_REPORT_GITHUB_URL_BODY_MAX).trimEnd()}\n\n_(truncated)_`;
  }
  const params = new URLSearchParams({
    title: drillReportTitle(report),
    body,
  });
  return `https://github.com/${drillReportGithubRepo()}/issues/new?${params.toString()}`;
}

/**
 * Mirror a report to GitHub when DRILL_REPORT_GITHUB_TOKEN / GITHUB_TOKEN is set.
 * Returns null when no token or the API write fails — callers should still keep
 * the in-app inbox copy so classmates never need a GitHub login.
 */
export async function publishDrillReportToGitHub(params: {
  report: DrillAttemptReportRecord;
  message: string;
  reporterEmail?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ issueUrl: string; issueNumber: number } | null> {
  const token = drillReportGithubToken();
  if (!token) return null;

  const fetchImpl = params.fetchImpl ?? fetch;
  const repo = drillReportGithubRepo();
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "encore-drill-report",
      },
      body: JSON.stringify({
        title: drillReportTitle(params.report),
        body: drillReportBody(params.report, params.message, {
          reporterEmail: params.reporterEmail,
        }),
      }),
    });

    if (!response.ok) return null;
    const payload = (await response.json()) as { html_url?: string; number?: number };
    if (typeof payload.html_url !== "string" || typeof payload.number !== "number") {
      return null;
    }
    return { issueUrl: payload.html_url, issueNumber: payload.number };
  } catch {
    return null;
  }
}
