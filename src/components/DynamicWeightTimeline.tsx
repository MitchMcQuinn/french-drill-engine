"use client";

import React, { useMemo, useRef, useState } from "react";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  ANALYTICS_FAMILIES,
  ANALYTICS_TIME_RANGES,
  analyticsPageBlurb,
  buildDynamicWeightSeries,
  categoriesForFamily,
  clipSeriesToWindow,
  formatPlayheadTime,
  formatTimelineTick,
  seriesValueAt,
  timeRangeBounds,
  topicChangesNear,
  uniqueTimeTicks,
  weightAxisTickColor,
  type AnalyticsFamily,
  type AnalyticsTimeRange,
  type AnalyticsTimeline,
} from "@/lib/analytics-timeline";
import type { NodeCategory } from "@/lib/types";

const LINE_COLORS = [
  "#fafafa",
  "#34d399",
  "#fbbf24",
  "#38bdf8",
  "#f87171",
  "#c084fc",
  "#fb923c",
  "#22d3ee",
];

type CategoryFilter = "all" | NodeCategory;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function Chart({
  series,
  hidden,
  startMs,
  endMs,
  range,
  playheadMs,
  onPlayhead,
}: {
  series: ReturnType<typeof clipSeriesToWindow>;
  hidden: Set<string>;
  startMs: number;
  endMs: number;
  range: AnalyticsTimeRange;
  playheadMs: number | null;
  onPlayhead: (ms: number | null) => void;
}) {
  const width = 720;
  const height = 280;
  const pad = { top: 16, right: 16, bottom: 32, left: 40 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const span = Math.max(1, endMs - startMs);
  const yMin = 0;
  const yMax = 100;
  const visible = series.filter((s) => !hidden.has(s.id));

  const xOf = (t: number) => pad.left + ((t - startMs) / span) * innerW;
  const yOf = (v: number) => pad.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  const xTicks = uniqueTimeTicks(startMs, endMs, range);
  const yTicks = [0, 50, 100];

  const fromClientX = (clientX: number, target: SVGSVGElement) => {
    const box = target.getBoundingClientRect();
    const viewX = ((clientX - box.left) / Math.max(1, box.width)) * width;
    const t = startMs + ((viewX - pad.left) / innerW) * span;
    return clamp(t, startMs, endMs);
  };

  const innerLeftPct = (pad.left / width) * 100;
  const innerTopPct = (pad.top / height) * 100;
  const innerWPct = (innerW / width) * 100;
  const innerHPct = (innerH / height) * 100;
  const markerStyle = (t: number, weight: number) => ({
    left: `${innerLeftPct + ((t - startMs) / span) * innerWPct}%`,
    top: `${innerTopPct + (1 - (weight - yMin) / (yMax - yMin)) * innerHPct}%`,
  });

  return (
    <div className="relative">
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-[220px] sm:h-[280px] touch-none"
      role="img"
      aria-label="Adaptive priority over time"
      data-analytics-chart
      onPointerLeave={() => onPlayhead(null)}
      onPointerDown={(e) => {
        (e.target as SVGSVGElement).setPointerCapture?.(e.pointerId);
        onPlayhead(fromClientX(e.clientX, e.currentTarget));
      }}
      onPointerMove={(e) => {
        if (e.buttons === 0 && e.pointerType === "mouse") {
          onPlayhead(fromClientX(e.clientX, e.currentTarget));
          return;
        }
        if (e.buttons > 0) onPlayhead(fromClientX(e.clientX, e.currentTarget));
      }}
    >
      {yTicks.map((tick) => {
        const y = yOf(tick);
        return (
          <g key={`y-${tick}`}>
            <line
              x1={pad.left}
              x2={pad.left + innerW}
              y1={y}
              y2={y}
              stroke="#27272a"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={y + 3}
              textAnchor="end"
              fill={weightAxisTickColor(tick)}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="600"
            >
              {tick}
            </text>
          </g>
        );
      })}
      {visible.map((s) => {
        const color = LINE_COLORS[series.findIndex((row) => row.id === s.id) % LINE_COLORS.length];
        const pts = s.points
          .map((p) => `${xOf(p.t).toFixed(1)},${yOf(p.weight).toFixed(1)}`)
          .join(" ");
        if (!pts) return null;
        return (
          <g key={s.id}>
            <polyline
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={pts}
            />
          </g>
        );
      })}
      {playheadMs !== null && (
        <g data-analytics-playhead>
          <line
            x1={xOf(playheadMs)}
            x2={xOf(playheadMs)}
            y1={pad.top}
            y2={pad.top + innerH}
            stroke="#a1a1aa"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        </g>
      )}
      {xTicks.map((t, i) => (
        <text
          key={`x-${t}`}
          x={xOf(t)}
          y={height - 10}
          textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
          className="fill-zinc-500"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          {formatTimelineTick(t, range, span)}
        </text>
      ))}
    </svg>
      <div className="absolute inset-0 pointer-events-none">
        {visible.flatMap((s) => {
          const color = LINE_COLORS[series.findIndex((row) => row.id === s.id) % LINE_COLORS.length];
          return (s.markers ?? []).map((marker) => (
            <button
              key={`${s.id}-${marker.t}`}
              type="button"
              data-analytics-topic-marker
              data-added={marker.added.join(",")}
              data-removed={marker.removed.join(",")}
              aria-label={[
                s.label,
                marker.added.length ? `added ${marker.added.join(", ")}` : "",
                marker.removed.length ? `removed ${marker.removed.join(", ")}` : "",
              ]
                .filter(Boolean)
                .join(": ")}
              className="absolute pointer-events-auto -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer"
              style={markerStyle(marker.t, marker.weight)}
              onPointerDown={(event) => {
                event.stopPropagation();
                onPlayhead(marker.t);
              }}
            >
              {marker.added.length > 0 && (
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full border text-[11px] font-bold leading-none text-emerald-400 bg-zinc-950"
                  style={{ borderColor: color }}
                >
                  +
                </span>
              )}
              {marker.removed.length > 0 && (
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full border text-[11px] font-bold leading-none text-rose-400 bg-zinc-950"
                  style={{ borderColor: color }}
                >
                  −
                </span>
              )}
            </button>
          ));
        })}
      </div>
    </div>
  );
}

function Scrubber({
  startFrac,
  endFrac,
  onChange,
}: {
  startFrac: number;
  endFrac: number;
  onChange: (start: number, end: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<"move" | "start" | "end" | null>(null);
  const origin = useRef({ x: 0, start: 0, end: 1 });

  const fracFromClientX = (clientX: number) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box) return 0;
    return clamp((clientX - box.left) / box.width, 0, 1);
  };

  const onPointerDown = (
    mode: "move" | "start" | "end",
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    drag.current = mode;
    origin.current = { x: event.clientX, start: startFrac, end: endFrac };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const box = trackRef.current?.getBoundingClientRect();
    if (!box) return;
    const dx = (event.clientX - origin.current.x) / box.width;
    const minSpan = 0.04;
    if (drag.current === "move") {
      const span = origin.current.end - origin.current.start;
      const nextStart = clamp(origin.current.start + dx, 0, 1 - span);
      onChange(nextStart, nextStart + span);
      return;
    }
    if (drag.current === "start") {
      onChange(clamp(origin.current.start + dx, 0, origin.current.end - minSpan), origin.current.end);
      return;
    }
    onChange(origin.current.start, clamp(origin.current.end + dx, origin.current.start + minSpan, 1));
  };

  const stop = () => {
    drag.current = null;
  };

  return (
    <div
      ref={trackRef}
      data-analytics-scrubber
      className="relative h-8 rounded-md bg-black border border-zinc-800 cursor-pointer touch-none"
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerDown={(event) => {
        const f = fracFromClientX(event.clientX);
        if (f < startFrac || f > endFrac) {
          const span = endFrac - startFrac;
          const nextStart = clamp(f - span / 2, 0, 1 - span);
          onChange(nextStart, nextStart + span);
        }
      }}
    >
      <div
        className="absolute inset-y-0.5 rounded bg-zinc-500/70 border border-white/50"
        style={{ left: `${startFrac * 100}%`, width: `${(endFrac - startFrac) * 100}%` }}
        onPointerDown={(event) => onPointerDown("move", event)}
      >
        <div
          className="absolute left-0 top-0 h-full w-2 cursor-ew-resize"
          onPointerDown={(event) => onPointerDown("start", event)}
        />
        <div
          className="absolute right-0 top-0 h-full w-2 cursor-ew-resize"
          onPointerDown={(event) => onPointerDown("end", event)}
        />
      </div>
    </div>
  );
}

export function DynamicWeightTimeline({
  timeline,
  longestStreak,
}: {
  timeline: AnalyticsTimeline;
  longestStreak: number;
}) {
  const [range, setRange] = useState<AnalyticsTimeRange>("week");
  const [family, setFamily] = useState<AnalyticsFamily>("grammar");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [viewStartFrac, setViewStartFrac] = useState(0);
  const [viewEndFrac, setViewEndFrac] = useState(1);
  const [playheadMs, setPlayheadMs] = useState<number | null>(null);
  const now = useMemo(() => new Date(), []);

  const earliest = useMemo(() => {
    if (timeline.events.length === 0) return undefined;
    return Math.min(...timeline.events.map((e) => new Date(e.created_at).getTime()));
  }, [timeline.events]);

  const bounds = useMemo(
    () => timeRangeBounds(range, now, earliest),
    [range, now, earliest]
  );

  const series = useMemo(
    () =>
      buildDynamicWeightSeries({
        timeline,
        family,
        category,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
      }),
    [timeline, family, category, bounds]
  );

  const viewStartMs = bounds.startMs + (bounds.endMs - bounds.startMs) * viewStartFrac;
  const viewEndMs = bounds.startMs + (bounds.endMs - bounds.startMs) * viewEndFrac;
  const visibleSeries = useMemo(
    () => clipSeriesToWindow(series, viewStartMs, viewEndMs),
    [series, viewStartMs, viewEndMs]
  );

  const subcategories = categoriesForFamily(family);
  const inspectMs = playheadMs ?? viewEndMs;
  const topicChanges = topicChangesNear(
    visibleSeries,
    playheadMs,
    viewEndMs - viewStartMs,
    hidden
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">Analytics</h1>
          <p className="text-sm text-zinc-400 mt-0.5">{analyticsPageBlurb()}</p>
        </div>
        <div
          data-analytics-best-streak={longestStreak}
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-right"
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 inline-flex items-center justify-end gap-1">
            Best streak
            <InfoTooltip text="Longest run of consecutive correct graded drills. A miss resets the run. This is the all-time record for your account." />
          </div>
          <div className="text-2xl font-semibold font-mono text-white leading-tight">{longestStreak}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Time range">
        {ANALYTICS_TIME_RANGES.map((option) => (
          <button
            key={option.id}
            type="button"
            data-analytics-range={option.id}
            aria-pressed={range === option.id}
            onClick={() => {
              setRange(option.id);
              setViewStartFrac(0);
              setViewEndFrac(1);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              range === option.id
                ? "bg-white text-black"
                : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Grammar or Lexicon">
          {ANALYTICS_FAMILIES.map((option) => (
            <button
              key={option.id}
              type="button"
              data-analytics-family={option.id}
              aria-pressed={family === option.id}
              onClick={() => {
                setFamily(option.id);
                setCategory("all");
                setHidden(new Set());
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                family === option.id
                  ? "bg-white text-black"
                  : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Topic">
          <button
            type="button"
            data-analytics-category="all"
            aria-pressed={category === "all"}
            onClick={() => {
              setCategory("all");
              setHidden(new Set());
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              category === "all"
                ? "bg-white text-black"
                : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
            }`}
          >
            All {family === "grammar" ? "grammar" : "lexicon"}
          </button>
          {subcategories.map((option) => (
            <button
              key={option.key}
              type="button"
              data-analytics-category={option.key}
              aria-pressed={category === option.key}
              onClick={() => {
                setCategory(option.key);
                setHidden(new Set());
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                category === option.key
                  ? "bg-white text-black"
                  : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
            Adaptive priority
            <InfoTooltip text="Priority (0–100) is the dynamic weight of the topics in each drill. It rises after misses and falls after clean answers. + / − marks a topic joining or leaving that line, which is why a clean streak can still jump when the next drill uses a different topic." />
          </h2>
          {playheadMs !== null && (
            <span className="text-[11px] font-mono text-zinc-400">
              {formatPlayheadTime(playheadMs, range, viewEndMs - viewStartMs)}
            </span>
          )}
        </div>

        {visibleSeries.length === 0 ? (
          <div className="h-[220px] sm:h-[280px] flex items-center justify-center text-sm text-zinc-500 px-4 text-center">
            No adaptive-priority history in this range. Grade a few drills and the lines will appear as topics heat up or cool down.
          </div>
        ) : (
          <Chart
            series={visibleSeries}
            hidden={hidden}
            startMs={viewStartMs}
            endMs={viewEndMs}
            range={range}
            playheadMs={playheadMs}
            onPlayhead={setPlayheadMs}
          />
        )}

        <div
          data-analytics-topic-change
          className="min-h-[2.5rem] flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400"
        >
          {topicChanges.length > 0 ? (
            topicChanges.map((change) => (
              <div key={change.seriesId} className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-zinc-500">{change.seriesLabel}</span>
                {change.marker.added.map((label) => (
                  <span key={`a-${label}`} className="text-emerald-400">
                    + {label}
                  </span>
                ))}
                {change.marker.removed.map((label) => (
                  <span key={`r-${label}`} className="text-rose-400">
                    − {label}
                  </span>
                ))}
              </div>
            ))
          ) : (
            <span className="text-zinc-600">
              + topic joined this drill · − topic left this drill
            </span>
          )}
        </div>

        <Scrubber
          startFrac={viewStartFrac}
          endFrac={viewEndFrac}
          onChange={(start, end) => {
            setViewStartFrac(start);
            setViewEndFrac(end);
          }}
        />

        {series.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {series.map((s, i) => {
              const on = !hidden.has(s.id);
              const value = seriesValueAt(s, inspectMs);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    const next = new Set(hidden);
                    if (next.has(s.id)) next.delete(s.id);
                    else next.add(s.id);
                    setHidden(next);
                  }}
                  className={`inline-flex items-center gap-1.5 text-xs cursor-pointer ${
                    on ? "text-zinc-200" : "text-zinc-600"
                  }`}
                >
                  <span
                    className="h-1.5 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: on ? LINE_COLORS[i % LINE_COLORS.length] : "#3f3f46" }}
                  />
                  <span className="truncate max-w-[10rem]">{s.label}</span>
                  {value !== null && (
                    <span className="font-mono text-zinc-500">{value.toFixed(0)}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
