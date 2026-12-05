"use client";

import React, { useState } from "react";

export type BottleneckOverviewLang = "fr" | "en";

/** True when an English twin is available and distinct from the primary summary. */
export function hasBottleneckOverviewToggle(
  summary: string,
  summaryEn?: string | null
): boolean {
  const en = summaryEn?.trim() ?? "";
  if (!en) return false;
  return en !== summary.trim();
}

export function bottleneckOverviewToggleLabel(lang: BottleneckOverviewLang): string {
  return lang === "fr" ? "English" : "Français";
}

export function nextBottleneckOverviewLang(
  lang: BottleneckOverviewLang
): BottleneckOverviewLang {
  return lang === "fr" ? "en" : "fr";
}

/**
 * Grammar Bottleneck overview copy. French is primary when a bilingual pair
 * exists; a trailing text link toggles English ↔ Français.
 */
export function BottleneckOverviewText(props: {
  summary: string;
  summaryEn?: string | null;
  /** Optional post-process (e.g. formatGradeFeedback) applied to the visible text. */
  formatText?: (text: string) => string;
  className?: string;
}) {
  const { summary, summaryEn, formatText, className } = props;
  const canToggle = hasBottleneckOverviewToggle(summary, summaryEn);
  const [lang, setLang] = useState<BottleneckOverviewLang>("fr");

  const raw =
    canToggle && lang === "en" && summaryEn ? summaryEn : summary;
  const text = formatText ? formatText(raw) : raw;

  return (
    <p className={className ?? "text-sm text-zinc-300 mt-1"}>
      <span>{text}</span>
      {canToggle ? (
        <>
          {" "}
          <button
            type="button"
            className="underline decoration-zinc-500 underline-offset-2 text-zinc-400 hover:text-zinc-200 transition-colors"
            onClick={() => setLang((current) => nextBottleneckOverviewLang(current))}
          >
            {bottleneckOverviewToggleLabel(lang)}
          </button>
        </>
      ) : null}
    </p>
  );
}
