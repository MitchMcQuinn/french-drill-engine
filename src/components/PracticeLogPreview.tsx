"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Flag, RotateCcw, X } from "lucide-react";
import { BottleneckOverviewText } from "@/components/BottleneckOverviewText";
import { ClozePrompt } from "@/components/ClozePrompt";
import { PageLoading } from "@/components/LoadingArrows";
import { PracticeInputInstruction } from "@/components/PracticeInputInstruction";
import { diffFrenchWords, type DiffToken } from "@/lib/diff";
import {
  PRACTICE_INPUT_INSTRUCTION_CLASS,
  practiceConjugationCardTitle,
  practiceConjugationGradeChip,
  practiceLine1DiffTitle,
  practicePassFixLabel,
  practiceReplayHref,
  practiceResponseFieldLabel,
  practiceTransformationCardTitle,
  practiceTransformationDiffTitle,
  practiceTransformationFieldLabel,
  practiceTransformationGradeChip,
  type PracticeLogPreviewDto,
} from "@/lib/practice-ux";
import type { VerbConjugationTable } from "@/lib/types";

const REPORT_MESSAGE_MAX = 1000;

function DiffTokens({ tokens }: { tokens: DiffToken[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-sm leading-relaxed">
      {tokens.map((tok, idx) => (
        <span
          key={`${tok.status}-${idx}-${tok.text}`}
          className={
            tok.status === "equal"
              ? "text-zinc-200"
              : tok.status === "removed"
                ? "line-through bg-rose-950/80 border border-rose-500/40 text-rose-300 px-1.5 py-0.5 rounded"
                : "bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold px-1.5 py-0.5 rounded"
          }
        >
          {tok.text}
        </span>
      ))}
    </div>
  );
}

function ConjugationReference({ table }: { table: VerbConjugationTable }) {
  return (
    <div data-practice-chrome="verb-reference" className="rounded-lg bg-black border border-zinc-800 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            Conjugation reference
          </div>
          <div className="text-sm font-semibold text-white">
            <span className="italic">{table.infinitive}</span>
            <span className="text-zinc-500 font-medium"> · </span>
            <span>{table.tense_mood_label}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <span className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-200">
            {table.group_label}
          </span>
          {table.irregular ? (
            <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-950/40 text-amber-200">
              {table.irregular_note || "irrégulier"}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-zinc-300">
              régulier
            </span>
          )}
        </div>
      </div>
      {table.notes ? <p className="text-xs text-zinc-400">{table.notes}</p> : null}
      <table className="w-full text-sm table-fixed">
        <tbody>
          {table.rows.map((row) => {
            const absent = row.form === "—" || row.form === "–";
            return (
              <tr
                key={`${row.pronoun}-${row.form}`}
                className={
                  row.highlight
                    ? "bg-emerald-950/40 text-emerald-100"
                    : absent
                      ? "text-zinc-600"
                      : "text-zinc-200"
                }
              >
                <th
                  scope="row"
                  className={`w-[34%] py-1.5 pr-3 font-medium whitespace-nowrap ${
                    row.highlight ? "text-emerald-200" : absent ? "text-zinc-600" : "text-zinc-400"
                  }`}
                >
                  {row.pronoun}
                </th>
                <td className={`py-1.5 font-mono ${row.highlight ? "font-semibold" : ""}`}>{row.form}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function PracticeLogPreview({
  attemptId,
  fallbackVerb,
  onClose,
}: {
  attemptId: string;
  fallbackVerb?: string;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [preview, setPreview] = useState<PracticeLogPreviewDto | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportMessage, setReportMessage] = useState("");
  const [reportStatus, setReportStatus] = useState<"idle" | "sending" | "filed" | "github" | "error">(
    "idle"
  );
  const [reportError, setReportError] = useState("");
  const [reportHref, setReportHref] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setLoadError("");
    fetch(`/api/drill/preview?attemptId=${encodeURIComponent(attemptId)}`)
      .then(async (res) => {
        const payload = (await res.json()) as PracticeLogPreviewDto & { error?: string };
        if (!res.ok) throw new Error(payload.error || "Could not load this drill.");
        if (!cancelled) setPreview(payload);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load this drill.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  async function submitReport(event: React.FormEvent) {
    event.preventDefault();
    const note = reportMessage.trim();
    if (!note) return;
    setReportStatus("sending");
    setReportError("");
    try {
      const res = await fetch("/api/drill/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId, message: note }),
      });
      const payload = (await res.json()) as {
        error?: string;
        issueUrl?: string;
        githubUrl?: string;
      };
      if (!res.ok) {
        setReportStatus("error");
        setReportError(typeof payload.error === "string" ? payload.error : "Could not file the report.");
        return;
      }
      if (typeof payload.issueUrl === "string") {
        setReportHref(payload.issueUrl);
        setReportStatus("filed");
        setReportOpen(false);
        return;
      }
      if (typeof payload.githubUrl === "string") {
        setReportHref(payload.githubUrl);
        setReportStatus("github");
        setReportOpen(false);
        window.open(payload.githubUrl, "_blank", "noopener,noreferrer");
        return;
      }
      setReportStatus("error");
      setReportError("Could not file the report.");
    } catch {
      setReportStatus("error");
      setReportError("Could not file the report.");
    }
  }

  const line1Diff = preview
    ? diffFrenchWords(preview.user_line1, preview.canonical_line1, preview.diff_options)
    : [];
  const line2Diff = preview
    ? diffFrenchWords(preview.user_line2, preview.canonical_line2, preview.diff_options)
    : [];
  const line1Pass = preview?.line1_correct ?? false;
  const line2Pass = preview?.line2_correct ?? false;

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black"
      data-practice-log-preview={attemptId}
      role="dialog"
      aria-modal="true"
      aria-label="Previous drill preview"
    >
      <div className="h-full overflow-y-auto">
        <div className="min-h-full bg-black sm:bg-transparent sm:py-8 sm:px-4">
          <div className="mx-auto w-full max-w-3xl bg-black sm:rounded-xl sm:border sm:border-zinc-800 sm:shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-zinc-800 bg-black/95 px-4 py-3 sm:px-6 backdrop-blur">
              <button
                type="button"
                onClick={onClose}
                data-preview-close
                aria-label="Close preview"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  {preview?.verb ?? fallbackVerb ?? "Drill"}
                </p>
                {preview ? (
                  <p className="text-[11px] text-zinc-500 truncate">
                    {preview.tense} • {preview.frame} • {preview.clause_form}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href={practiceReplayHref(attemptId)}
                  data-redo-exercise={attemptId}
                  aria-label="Redo this exercise"
                  title="Redo this exercise"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </Link>
                <button
                  type="button"
                  data-report-exercise={attemptId}
                  aria-label={reportStatus === "filed" ? "Issue reported" : "Report an issue with this drill"}
                  title={reportStatus === "filed" ? "Issue reported" : "Report an issue with this drill"}
                  disabled={reportStatus === "filed" || reportStatus === "sending"}
                  onClick={() => {
                    if (reportStatus === "filed" || reportStatus === "sending") return;
                    setReportOpen((open) => !open);
                  }}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-md cursor-pointer ${
                    reportStatus === "filed"
                      ? "text-emerald-400 hover:text-emerald-300 hover:bg-zinc-900"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                  }`}
                >
                  <Flag className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-6 py-5 space-y-5">
              {loadError ? <p className="text-sm text-rose-400">{loadError}</p> : null}
              <PageLoading
                loading={!preview && !loadError}
                label="Loading preview"
                className="py-16"
                size="sm"
              >
              {preview ? (
                <>
                  <div
                    className={`rounded-xl border p-5 space-y-3 ${
                      preview.is_correct
                        ? "border-emerald-500/50 bg-zinc-950"
                        : "border-rose-500/50 bg-zinc-950"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {preview.is_correct ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-1">
                        <h2
                          className={`text-base font-semibold ${
                            preview.is_correct ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {preview.is_correct ? "Correct Execution" : "Grammar Bottleneck Detected"}
                        </h2>
                        <BottleneckOverviewText
                          summary={preview.feedback_summary}
                          summaryEn={preview.feedback_summary_en}
                          className="text-sm text-zinc-300"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span
                        data-preview-conj-chip
                        className={`px-2.5 py-1 rounded border ${
                          line1Pass
                            ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                            : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                        }`}
                      >
                        {practiceConjugationGradeChip()}: {practicePassFixLabel(line1Pass)}
                      </span>
                      {preview.line2_required ? (
                        <span
                          data-preview-trans-chip
                          className={`px-2.5 py-1 rounded border ${
                            line2Pass
                              ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                              : "border-rose-500/40 bg-rose-950/40 text-rose-300"
                          }`}
                        >
                          {practiceTransformationGradeChip()}: {practicePassFixLabel(line2Pass)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-5 space-y-2.5">
                    <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
                      {practiceConjugationCardTitle()}
                    </span>
                    <PracticeInputInstruction
                      tenseCode={preview.tense_code}
                      negative={preview.clause_negative}
                    />
                    <ClozePrompt
                      text={preview.line1_prompt}
                      glossTargets={preview.phrase_glosses ?? []}
                      className="text-xl sm:text-2xl font-medium text-white leading-relaxed"
                    />
                    {preview.gender_caption ? (
                      <p className="text-sm text-zinc-400">{preview.gender_caption}</p>
                    ) : null}
                    <div>
                      <p className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                        {practiceResponseFieldLabel()}
                      </p>
                      <p
                        data-preview-user-line1
                        className="rounded-lg border border-zinc-700 bg-black px-4 py-3 text-base text-white"
                      >
                        {preview.user_line1 || "—"}
                      </p>
                    </div>
                  </div>

                  {preview.line2_required ? (
                    <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-5 space-y-2.5">
                      <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
                        {practiceTransformationCardTitle()}
                      </span>
                      <p className={PRACTICE_INPUT_INSTRUCTION_CLASS}>{preview.line2_instruction}</p>
                      <div>
                        <p className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                          {practiceTransformationFieldLabel()}
                        </p>
                        <p
                          data-preview-user-line2
                          className="rounded-lg border border-zinc-700 bg-black px-4 py-3 text-base text-white"
                        >
                          {preview.user_line2 || "—"}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className={`grid gap-3 ${preview.line2_required ? "md:grid-cols-2" : ""}`}>
                    <div className="rounded-lg bg-black border border-zinc-800 p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        {practiceLine1DiffTitle()}
                      </div>
                      <DiffTokens tokens={line1Diff} />
                      <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900">
                        Canonical:{" "}
                        <span className="text-zinc-200">{preview.canonical_line1 || "—"}</span>
                      </div>
                    </div>
                    {preview.line2_required ? (
                      <div className="rounded-lg bg-black border border-zinc-800 p-4 space-y-2">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                          {practiceTransformationDiffTitle()}
                        </div>
                        <DiffTokens tokens={line2Diff} />
                        <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900">
                          Canonical:{" "}
                          <span className="text-zinc-200">{preview.canonical_line2 || "—"}</span>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {preview.error_tags.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-rose-400">What went wrong:</span>
                      {preview.error_tags.map((tag) => (
                        <span
                          key={tag.id}
                          data-error-tag={tag.id}
                          className="px-2 py-0.5 rounded bg-rose-950/40 text-rose-300 border border-rose-500/40 text-[11px]"
                        >
                          {tag.label}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {preview.conjugation_table ? (
                    <ConjugationReference table={preview.conjugation_table} />
                  ) : null}

                  {reportOpen || reportStatus === "error" ? (
                    <form
                      onSubmit={submitReport}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-2"
                    >
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        What was wrong with this drill?
                        <textarea
                          value={reportMessage}
                          onChange={(e) => setReportMessage(e.target.value.slice(0, REPORT_MESSAGE_MAX))}
                          maxLength={REPORT_MESSAGE_MAX}
                          rows={3}
                          required
                          autoFocus
                          data-report-message={attemptId}
                          placeholder="The prompt was missing the subject, the expected answer looks wrong…"
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
                        />
                      </label>
                      {reportStatus === "error" ? (
                        <p className="text-[11px] text-rose-400">{reportError}</p>
                      ) : null}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReportOpen(false);
                            setReportError("");
                            setReportStatus("idle");
                          }}
                          className="px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={reportStatus === "sending" || reportMessage.trim().length === 0}
                          className="px-3 py-1 rounded-md bg-white text-black text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                        >
                          {reportStatus === "sending" ? "Sending…" : "Send report"}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {reportStatus === "github" && reportHref ? (
                    <p className="text-[11px] text-zinc-400">
                      Finish sending this report on{" "}
                      <a
                        href={reportHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white underline underline-offset-2"
                      >
                        GitHub
                      </a>
                      .
                    </p>
                  ) : null}
                  {reportStatus === "filed" && reportHref ? (
                    <p className="text-[11px] text-emerald-400">
                      Report filed as{" "}
                      <a
                        href={reportHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2"
                      >
                        a GitHub issue
                      </a>
                      .
                    </p>
                  ) : null}
                </>
              ) : null}
              </PageLoading>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
