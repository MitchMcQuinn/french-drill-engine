"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ChevronRight, Flag, Loader2, RotateCcw } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PracticeLogPreview } from "@/components/PracticeLogPreview";
import { practiceLogPageBlurb } from "@/lib/config-ux";
import { practiceLogResponseTeaser, practiceReplayHref } from "@/lib/practice-ux";

const REPORT_MESSAGE_MAX = 1000;

interface ErrorTag {
  id: string;
  label: string;
}

interface RecentAttempt {
  id: string;
  verb: string;
  tense: string;
  frame: string;
  clause_form: string;
  user_line1: string;
  user_line2: string;
  is_correct: boolean;
  canonical_correction: string;
  error_tags: ErrorTag[];
  created_at: string;
}

export function PracticeLogPanel() {
  const [attempts, setAttempts] = useState<RecentAttempt[] | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then((payload: { recent_attempts?: RecentAttempt[] }) => {
        setAttempts(payload.recent_attempts ?? []);
      })
      .catch(() => setAttempts([]));
  }, []);

  if (!attempts) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading practice log...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
          Practice Log
        </h1>
        <p className="text-sm text-zinc-400 mt-0.5">{practiceLogPageBlurb()}</p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden" data-practice-log>
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-800 flex items-center gap-1.5">
          <h2 className="text-base font-semibold text-white">Recent drills</h2>
          <InfoTooltip text="Tap a drill to preview what you wrote and how it was graded. Redo runs it again; flag reports a problem." />
        </div>

        {attempts.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No exercises graded yet. Complete an exercise in Practice to start a log.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900">
            {attempts.map((att) => (
              <PracticeLogAttemptRow
                key={att.id}
                attempt={att}
                onPreview={() => setPreviewId(att.id)}
              />
            ))}
          </div>
        )}
      </div>

      {previewId ? (
        <PracticeLogPreview
          attemptId={previewId}
          fallbackVerb={attempts.find((a) => a.id === previewId)?.verb}
          onClose={() => setPreviewId(null)}
        />
      ) : null}
    </div>
  );
}

type ReportStatus = "idle" | "open" | "sending" | "filed" | "github" | "error";

function PracticeLogAttemptRow({
  attempt: att,
  onPreview,
}: {
  attempt: RecentAttempt;
  onPreview: () => void;
}) {
  const [reportStatus, setReportStatus] = useState<ReportStatus>("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [href, setHref] = useState<string | null>(null);
  const filed = reportStatus === "filed";

  async function submitReport(event: React.FormEvent) {
    event.preventDefault();
    const note = message.trim();
    if (!note) return;
    setReportStatus("sending");
    setError("");
    try {
      const res = await fetch("/api/drill/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId: att.id, message: note }),
      });
      const payload = (await res.json()) as {
        error?: string;
        issueUrl?: string;
        githubUrl?: string;
      };
      if (!res.ok) {
        setReportStatus("error");
        setError(typeof payload.error === "string" ? payload.error : "Could not file the report.");
        return;
      }
      if (typeof payload.issueUrl === "string") {
        setHref(payload.issueUrl);
        setReportStatus("filed");
        return;
      }
      if (typeof payload.githubUrl === "string") {
        setHref(payload.githubUrl);
        setReportStatus("github");
        window.open(payload.githubUrl, "_blank", "noopener,noreferrer");
        return;
      }
      setReportStatus("error");
      setError("Could not file the report.");
    } catch {
      setReportStatus("error");
      setError("Could not file the report.");
    }
  }

  return (
    <div className="px-5 sm:px-6 py-3.5 bg-black space-y-2.5">
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-preview-exercise={att.id}
          aria-label={`Preview ${att.verb} drill`}
          onClick={onPreview}
          className="min-w-0 flex-1 text-left cursor-pointer rounded-md -mx-1 px-1 py-0.5 hover:bg-zinc-950"
        >
          <div className="flex items-center gap-2 flex-wrap">
            {att.is_correct ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <span className="font-semibold text-sm text-white">{att.verb}</span>
            <span className="text-xs text-zinc-400">
              {att.tense} • {att.frame} • {att.clause_form}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400 truncate">
            {practiceLogResponseTeaser(att.user_line1, att.user_line2)}
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-zinc-600">
            {new Date(att.created_at).toLocaleString()}
          </p>
        </button>
        <div className="flex items-center gap-1 shrink-0 pt-0.5">
          <Link
            href={practiceReplayHref(att.id)}
            data-redo-exercise={att.id}
            aria-label="Redo this exercise"
            title="Redo this exercise"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </Link>
          <button
            type="button"
            data-report-exercise={att.id}
            aria-label={filed ? "Issue reported" : "Report an issue with this drill"}
            title={filed ? "Issue reported" : "Report an issue with this drill"}
            aria-expanded={reportStatus === "open"}
            disabled={filed || reportStatus === "sending"}
            onClick={() => {
              if (filed || reportStatus === "sending") return;
              setError("");
              setReportStatus((current) => (current === "open" ? "idle" : "open"));
            }}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-md cursor-pointer ${
              filed
                ? "text-emerald-400 hover:text-emerald-300 hover:bg-zinc-900"
                : "text-zinc-400 hover:text-white hover:bg-zinc-900"
            }`}
          >
            <Flag className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onPreview}
            aria-hidden="true"
            tabIndex={-1}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 hover:text-white hover:bg-zinc-900 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {reportStatus === "open" || reportStatus === "sending" || reportStatus === "error" ? (
        <form
          onSubmit={submitReport}
          className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-2"
        >
          <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            What was wrong with this drill?
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, REPORT_MESSAGE_MAX))}
              maxLength={REPORT_MESSAGE_MAX}
              rows={3}
              required
              autoFocus
              data-report-message={att.id}
              placeholder="The prompt was missing the subject, the expected answer looks wrong…"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
            />
          </label>
          {reportStatus === "error" ? (
            <p className="text-[11px] text-rose-400">{error}</p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setError("");
                setReportStatus("idle");
              }}
              className="px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reportStatus === "sending" || message.trim().length === 0}
              className="px-3 py-1 rounded-md bg-white text-black text-[11px] font-medium disabled:opacity-50 cursor-pointer"
            >
              {reportStatus === "sending" ? "Sending…" : "Send report"}
            </button>
          </div>
        </form>
      ) : null}

      {reportStatus === "github" && href ? (
        <p className="text-[11px] text-zinc-400">
          Finish sending this report on{" "}
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-white underline underline-offset-2"
          >
            GitHub
          </a>
          .
        </p>
      ) : null}

      {reportStatus === "filed" && href ? (
        <p className="text-[11px] text-emerald-400">
          Report filed as{" "}
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            a GitHub issue
          </a>
          .
        </p>
      ) : null}
    </div>
  );
}
