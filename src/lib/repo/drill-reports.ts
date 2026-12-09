import crypto from "crypto";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import type { DrillAttemptReportRecord } from "@/db/repository";
import { drillReports } from "@/db/schema";
import {
  drillReportBody,
  drillReportTitle,
  publishDrillReportToGitHub,
} from "@/lib/drill-report";

export const DRILL_REPORT_STATUSES = ["open", "resolved"] as const;
export type DrillReportStatus = (typeof DRILL_REPORT_STATUSES)[number];

export type DrillReportRecord = {
  id: string;
  created_at: string;
  updated_at: string;
  attempt_id: string;
  viewer_id: string;
  reporter_email: string;
  message: string;
  title: string;
  body: string;
  status: DrillReportStatus;
  github_issue_url: string | null;
  github_issue_number: number | null;
  verb: string;
  tense: string;
  frame: string;
  clause_form: string;
};

function rowToRecord(row: typeof drillReports.$inferSelect): DrillReportRecord {
  const status = DRILL_REPORT_STATUSES.includes(row.status as DrillReportStatus)
    ? (row.status as DrillReportStatus)
    : "open";
  return {
    id: row.id,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    attempt_id: row.attemptId,
    viewer_id: row.viewerId,
    reporter_email: row.reporterEmail,
    message: row.message,
    title: row.title,
    body: row.body,
    status,
    github_issue_url: row.githubIssueUrl ?? null,
    github_issue_number: row.githubIssueNumber ?? null,
    verb: row.verb,
    tense: row.tense,
    frame: row.frame,
    clause_form: row.clauseForm,
  };
}

export function listDrillReports(params?: {
  status?: DrillReportStatus | "all";
  limit?: number;
}): DrillReportRecord[] {
  const limit = Math.max(1, Math.min(params?.limit ?? 100, 300));
  const status = params?.status ?? "open";
  const db = getDb();
  const rows =
    status === "all"
      ? db.select().from(drillReports).orderBy(desc(drillReports.createdAt)).limit(limit).all()
      : db
          .select()
          .from(drillReports)
          .where(eq(drillReports.status, status))
          .orderBy(desc(drillReports.createdAt))
          .limit(limit)
          .all();
  return rows.map(rowToRecord);
}

export function getDrillReportById(id: string): DrillReportRecord | null {
  if (!id) return null;
  const row = getDb().select().from(drillReports).where(eq(drillReports.id, id)).get();
  return row ? rowToRecord(row) : null;
}

export function setDrillReportStatus(
  id: string,
  status: DrillReportStatus
): DrillReportRecord | null {
  const existing = getDrillReportById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  getDb()
    .update(drillReports)
    .set({ status, updatedAt: now })
    .where(eq(drillReports.id, id))
    .run();
  return getDrillReportById(id);
}

function attachGithubIssue(
  id: string,
  issue: { issueUrl: string; issueNumber: number }
): void {
  const now = new Date().toISOString();
  getDb()
    .update(drillReports)
    .set({
      githubIssueUrl: issue.issueUrl,
      githubIssueNumber: issue.issueNumber,
      updatedAt: now,
    })
    .where(eq(drillReports.id, id))
    .run();
}

/**
 * Always persist the learner report on Fly. Optionally mirror to GitHub when a
 * write token is configured — never require the classmate to open GitHub.
 */
export async function submitLearnerDrillReport(params: {
  report: DrillAttemptReportRecord;
  message: string;
  reporterEmail?: string;
  viewerId: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  filed: true;
  reportId: string;
  issueUrl?: string;
  issueNumber?: number;
}> {
  const message = params.message.trim();
  if (!message) throw new Error("Write a short note about what went wrong.");

  const now = new Date().toISOString();
  const id = `drep_${crypto.randomUUID().slice(0, 12)}`;
  const title = drillReportTitle(params.report);
  const body = drillReportBody(params.report, message, {
    reporterEmail: params.reporterEmail,
  });

  getDb()
    .insert(drillReports)
    .values({
      id,
      createdAt: now,
      updatedAt: now,
      attemptId: params.report.id,
      viewerId: params.viewerId,
      reporterEmail: params.reporterEmail?.trim() || "",
      message,
      title,
      body,
      status: "open",
      verb: params.report.roll.verb?.lemma?.trim() || "",
      tense: params.report.roll.tense_mood?.lemma?.trim() || "",
      frame: params.report.roll.syntactic_frame?.lemma?.trim() || "",
      clauseForm: params.report.roll.clause_form?.lemma?.trim() || "",
    })
    .run();

  const published = await publishDrillReportToGitHub({
    report: params.report,
    message,
    reporterEmail: params.reporterEmail,
    fetchImpl: params.fetchImpl,
  });

  if (published && "issueUrl" in published) {
    attachGithubIssue(id, published);
    return {
      filed: true,
      reportId: id,
      issueUrl: published.issueUrl,
      issueNumber: published.issueNumber,
    };
  }

  return { filed: true, reportId: id };
}
