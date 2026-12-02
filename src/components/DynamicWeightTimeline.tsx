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
  formatPlayheadStep,
  FOCUS_AXIS_TICKS,
  sequenceAxisLabels,
  sequenceEnd,
  seriesValueAt,
  stepsInRange,
  timeRangeBounds,
  topicsAtSequenceX,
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
  startX,
  endX,
  playheadX,
  onPlayhead,
}: {
  series: ReturnType<typeof clipSeriesToWindow>;
  hidden: Set<string>;
  startX: number;
  endX: number;
  playheadX: number | null;
  onPlayhead: (x: number | null) => void;
}) {
  const width = 720;
  const height = 280;
  const pad = { top: 16, right: 16, bottom: 28, left: 58 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const span = Math.max(1, endX - startX);
  const yMin = 0;
  const yMax = 100;
  const visible = series.filter((s) => !hidden.has(s.id));
  const axis = sequenceAxisLabels();

  const xOf = (t: number) => pad.left + ((t - startX) / span) * innerW;
  const yOf = (v: number) => pad.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;
  const yTicks = FOCUS_AXIS_TICKS;

  const fromClientX = (clientX: number, target: SVGSVGElement) => {
    const box = target.getBoundingClientRect();
    const viewX = ((clientX - box.left) / Math.max(1, box.width)) * width;
    const t = startX + ((viewX - pad.left) / innerW) * span;
    return clamp(t, startX, endX);
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-[220px] sm:h-[280px] touch-none"
      role="img"
      aria-label="Focus on weak topics over time"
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
        const y = yOf(tick.value);
        return (
          <g key={`y-${tick.label}`}>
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
              fill={weightAxisTickColor(tick.value)}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="600"
            >
              {tick.label}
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
            {(s.markers ?? []).flatMap((marker) => {
              const baseY = yOf(seriesValueAt(s, marker.t) ?? 50);
              const glyphs: Array<{ glyph: string; fill: string }> = [];
              if (marker.added.length > 0) glyphs.push({ glyph: "+", fill: "#34d399" });
              if (marker.removed.length > 0) glyphs.push({ glyph: "−", fill: "#a1a1aa" });
              return glyphs.map((item, gi) => {
                const y = baseY + (gi - (glyphs.length - 1) / 2) * 16;
                return (
                  <g
                    key={`${s.id}-${marker.t}-${item.glyph}`}
                    data-analytics-topic-marker
                    data-analytics-marker-kind={item.glyph === "+" ? "on" : "off"}
                  >
                    <circle cx={xOf(marker.t)} cy={y} r="7" fill="#09090b" stroke={item.fill} />
                    <text
                      x={xOf(marker.t)}
                      y={y + 3.5}
                      textAnchor="middle"
                      fill={item.fill}
                      fontSize="10"
                      fontFamily="ui-monospace, monospace"
                      fontWeight="700"
                    >
                      {item.glyph}
                    </text>
                  </g>
                );
              });
            })}
          </g>
        );
      })}
      {playheadX !== null && (
        <g data-analytics-playhead>
          <line
            x1={xOf(playheadX)}
            x2={xOf(playheadX)}
            y1={pad.top}
            y2={pad.top + innerH}
            stroke="#a1a1aa"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        </g>
      )}
      <text
        x={pad.left}
        y={height - 8}
        textAnchor="start"
        className="fill-zinc-600"
        fontSize="10"
        fontFamily="ui-monospace, monospace"
      >
        {axis.start}
      </text>
      <text
        x={pad.left + innerW}
        y={height - 8}
        textAnchor="end"
        className="fill-zinc-600"
        fontSize="10"
        fontFamily="ui-monospace, monospace"
      >
        {axis.end}
      </text>
    </svg>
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
  const [playheadX, setPlayheadX] = useState<number | null>(null);
  const now = useMemo(() => new Date(), []);

  const earliest = useMemo(() => {
    if (timeline.events.length === 0) return undefined;
    return Math.min(...timeline.events.map((e) => new Date(e.created_at).getTime()));
  }, [timeline.events]);

  const bounds = useMemo(
    () => timeRangeBounds(range, now, earliest),
    [range, now, earliest]
  );

  const steps = useMemo(
    () => stepsInRange(timeline.events, bounds.startMs, bounds.endMs),
    [timeline.events, bounds]
  );
  const xEnd = sequenceEnd(steps.length);

  const series = useMemo(
    () =>
      buildDynamicWeightSeries({
        timeline,
        family,
        category,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        steps,
      }),
    [timeline, family, category, bounds, steps]
  );

  const viewStartX = xEnd * viewStartFrac;
  const viewEndX = xEnd * viewEndFrac;
  const visibleSeries = useMemo(
    () => clipSeriesToWindow(series, viewStartX, viewEndX),
    [series, viewStartX, viewEndX]
  );

  const subcategories = categoriesForFamily(family);
  const inspectX = playheadX ?? viewEndX;
  const lemmaById = useMemo(
    () => new Map(timeline.nodes.map((node) => [node.node_id, node.lemma])),
    [timeline.nodes]
  );
  const allowedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const node of timeline.nodes) {
      if (node.family !== family) continue;
      if (category !== "all" && node.category !== category) continue;
      ids.add(node.node_id);
    }
    return ids;
  }, [timeline.nodes, family, category]);
  const playheadTopics = topicsAtSequenceX(steps, playheadX, lemmaById, allowedNodeIds);
  const playheadLabel = formatPlayheadStep(playheadX, steps.length, steps);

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
              setPlayheadX(null);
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
            Focus on weak topics
            <InfoTooltip text="Each line is how likely that concept is to appear, mapped onto the Focus on weak topics guardrail: Low is a known topic near the floor, High is a weak topic near the ceiling. Only a miss pushes the line up. A clean streak, a newly practiced topic, and Grammar/Lexicon toggles do not. + / − mark those toggles, not dice-roll topic changes." />
          </h2>
          <span className="text-[11px] font-mono text-zinc-400 min-h-[1rem]">
            {playheadLabel ?? "\u00a0"}
          </span>
        </div>

        {visibleSeries.length === 0 ? (
          <div className="h-[220px] sm:h-[280px] flex items-center justify-center text-sm text-zinc-500 px-4 text-center">
            No drills in this range yet. Grade a few — misses raise a concept toward High; clean answers ease it toward Low.
          </div>
        ) : (
          <Chart
            series={visibleSeries}
            hidden={hidden}
            startX={viewStartX}
            endX={viewEndX}
            playheadX={playheadX}
            onPlayhead={setPlayheadX}
          />
        )}

        {visibleSeries.length > 0 && (
          <div
            data-analytics-drill-topics
            className="min-h-[2.5rem] flex flex-wrap content-start gap-x-3 gap-y-1 text-[11px] text-zinc-400"
          >
            {playheadTopics.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        )}

        {series.some((s) => (s.markers ?? []).length > 0) && (
          <p className="text-[11px] text-zinc-600">
            + turned on in Grammar or Lexicon · − turned off
          </p>
        )}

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
              const value = seriesValueAt(s, inspectX);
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
