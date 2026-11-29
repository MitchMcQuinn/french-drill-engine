"use client";

import React from "react";
import { InfoTooltip } from "@/components/InfoTooltip";
import type { AnalyticsProgress } from "@/lib/analytics-insights";

const LINE_COLORS = ["#ffffff", "#34d399", "#fbbf24", "#38bdf8"];

interface SeriesPoint {
  x: number;
  y: number;
  label: string;
}

function chartLayout(width: number, height: number) {
  const pad = { top: 14, right: 20, bottom: 28, left: 36 };
  return {
    pad,
    innerW: width - pad.left - pad.right,
    innerH: height - pad.top - pad.bottom,
    width,
    height,
  };
}

function scaleX(i: number, n: number, innerW: number): number {
  if (n <= 1) return innerW / 2;
  return (i / (n - 1)) * innerW;
}

function scaleY(value: number, min: number, max: number, innerH: number): number {
  const span = max - min || 1;
  return innerH - ((value - min) / span) * innerH;
}

function polyline(points: SeriesPoint[], layout: ReturnType<typeof chartLayout>): string {
  return points
    .map(
      (p) =>
        `${layout.pad.left + p.x},${layout.pad.top + p.y}`
    )
    .join(" ");
}

function LinePlot(props: {
  title: string;
  series: Array<{ name: string; color: string; values: number[]; labels: string[] }>;
  yMin?: number;
  yMax?: number;
  ySuffix?: string;
  empty: string;
}) {
  const width = 480;
  const height = 180;
  const layout = chartLayout(width, height);
  const n = props.series[0]?.values.length ?? 0;
  if (n === 0) {
    return <EmptyPlot message={props.empty} />;
  }

  const yMin = props.yMin ?? 0;
  const yMax = props.yMax ?? 100;
  const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];
  const xLabels = props.series[0].labels;
  const xTicks = n === 1 ? [0] : n === 2 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-[180px]"
      role="img"
      aria-label={props.title}
    >
      {yTicks.map((tick) => {
        const y = layout.pad.top + scaleY(tick, yMin, yMax, layout.innerH);
        return (
          <g key={`y-${tick}`}>
            <line
              x1={layout.pad.left}
              x2={layout.pad.left + layout.innerW}
              y1={y}
              y2={y}
              stroke="#27272a"
              strokeWidth="1"
            />
            <text
              x={layout.pad.left - 8}
              y={y + 3}
              textAnchor="end"
              className="fill-zinc-500"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
            >
              {tick}
              {props.ySuffix ?? ""}
            </text>
          </g>
        );
      })}
      {props.series.map((s) => {
        const pts: SeriesPoint[] = s.values.map((v, i) => ({
          x: scaleX(i, n, layout.innerW),
          y: scaleY(v, yMin, yMax, layout.innerH),
          label: `${s.name}: ${v}${props.ySuffix ?? ""} · ${s.labels[i]}`,
        }));
        return (
          <g key={s.name}>
            <polyline
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polyline(pts, layout)}
            />
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={layout.pad.left + p.x}
                cy={layout.pad.top + p.y}
                r={n <= 12 ? 3 : 2}
                fill={s.color}
              >
                <title>{p.label}</title>
              </circle>
            ))}
          </g>
        );
      })}
      {xTicks.map((i) => (
        <text
          key={`x-${i}`}
          x={layout.pad.left + scaleX(i, n, layout.innerW)}
          y={layout.height - 8}
          textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
          className="fill-zinc-500"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          {xLabels[i]}
        </text>
      ))}
    </svg>
  );
}

function BarPlot(props: {
  title: string;
  values: number[];
  labels: string[];
  empty: string;
}) {
  const width = 480;
  const height = 180;
  const layout = chartLayout(width, height);
  const n = props.values.length;
  if (n === 0) {
    return <EmptyPlot message={props.empty} />;
  }
  const yMax = Math.max(1, ...props.values);
  const gap = 6;
  const barW = Math.max(8, (layout.innerW - gap * (n - 1)) / n);
  const xTicks = n === 1 ? [0] : n === 2 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-[180px]"
      role="img"
      aria-label={props.title}
    >
      {[0, Math.round(yMax / 2), yMax].map((tick) => {
        const y = layout.pad.top + scaleY(tick, 0, yMax, layout.innerH);
        return (
          <g key={`y-${tick}`}>
            <line
              x1={layout.pad.left}
              x2={layout.pad.left + layout.innerW}
              y1={y}
              y2={y}
              stroke="#27272a"
              strokeWidth="1"
            />
            <text
              x={layout.pad.left - 8}
              y={y + 3}
              textAnchor="end"
              className="fill-zinc-500"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
            >
              {tick}
            </text>
          </g>
        );
      })}
      {props.values.map((v, i) => {
        const x = layout.pad.left + i * (barW + gap);
        const h = (v / yMax) * layout.innerH;
        const y = layout.pad.top + layout.innerH - h;
        return (
          <rect
            key={props.labels[i]}
            x={x}
            y={y}
            width={barW}
            height={Math.max(h, v > 0 ? 2 : 0)}
            rx="3"
            fill="#ffffff"
          >
            <title>{`${props.labels[i]}: ${v} drill${v === 1 ? "" : "s"}`}</title>
          </rect>
        );
      })}
      {xTicks.map((i) => (
        <text
          key={`x-${i}`}
          x={layout.pad.left + i * (barW + gap) + barW / 2}
          y={layout.height - 8}
          textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
          className="fill-zinc-500"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          {props.labels[i]}
        </text>
      ))}
    </svg>
  );
}

function EmptyPlot({ message }: { message: string }) {
  return (
    <div className="h-[180px] flex items-center justify-center text-sm text-zinc-500 px-4 text-center">
      {message}
    </div>
  );
}

function ChartCard({
  title,
  tooltip,
  legend,
  children,
}: {
  title: string;
  tooltip: string;
  legend?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:p-5 space-y-3 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
        <h3 className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
          {title}
          <InfoTooltip text={tooltip} />
        </h3>
        {legend}
      </div>
      {children}
    </div>
  );
}

function shortDate(isoDay: string): string {
  const [, mo, d] = isoDay.split("-");
  if (!mo || !d) return isoDay;
  return `${mo}/${d}`;
}

export function AnalyticsProgressCharts({ progress }: { progress: AnalyticsProgress }) {
  const rolling = progress.rolling_accuracy;
  const daily = progress.daily;
  const weights = progress.weight_trajectories;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-base font-semibold text-white">Progress over time</h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Accuracy, volume, and priority pressure as they change across drills.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Accuracy over attempts"
          tooltip="Rolling accuracy is a 5-drill window. Cumulative accuracy is every drill so far. Both should climb as a mechanic is mastered."
          legend={
            <div className="flex items-center gap-3 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-3 rounded-full bg-emerald-400" /> Rolling
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-3 rounded-full bg-white" /> Cumulative
              </span>
            </div>
          }
        >
          <LinePlot
            title="Accuracy over attempts"
            yMin={0}
            yMax={100}
            ySuffix="%"
            empty="Grade a few drills to plot rolling and cumulative accuracy."
            series={
              rolling.length === 0
                ? []
                : [
                    {
                      name: "Rolling",
                      color: "#34d399",
                      values: rolling.map((p) => p.rolling_accuracy_pct),
                      labels: rolling.map((p) => `#${p.index}`),
                    },
                    {
                      name: "Cumulative",
                      color: "#ffffff",
                      values: rolling.map((p) => p.cumulative_accuracy_pct),
                      labels: rolling.map((p) => `#${p.index}`),
                    },
                  ]
            }
          />
        </ChartCard>

        <ChartCard
          title="Drills per day"
          tooltip="How many graded exercises you completed on each calendar day (UTC)."
        >
          <BarPlot
            title="Drills per day"
            values={daily.map((d) => d.attempts)}
            labels={daily.map((d) => shortDate(d.date))}
            empty="No daily volume yet."
          />
        </ChartCard>

        <ChartCard
          title="Daily accuracy"
          tooltip="Percent of drills you passed cleanly on each day. Use this to see whether a study day actually improved."
        >
          <LinePlot
            title="Daily accuracy"
            yMin={0}
            yMax={100}
            ySuffix="%"
            empty="Need at least one graded day to show daily accuracy."
            series={
              daily.length === 0
                ? []
                : [
                    {
                      name: "Daily accuracy",
                      color: "#34d399",
                      values: daily.map((d) => d.accuracy_pct),
                      labels: daily.map((d) => shortDate(d.date)),
                    },
                  ]
            }
          />
        </ChartCard>

        <ChartCard
          title="Priority pressure"
          tooltip="Adaptive weights (5–100) for the hottest grammar mechanics. A falling line means that bottleneck is cooling off."
          legend={
            weights.length > 0 ? (
              <div className="flex flex-wrap sm:justify-end gap-x-3 gap-y-1 text-[10px] font-mono text-zinc-500 sm:max-w-[60%]">
                {weights.map((w, i) => (
                  <span key={w.node_id} className="inline-flex items-center gap-1 truncate">
                    <span
                      className="h-1.5 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: LINE_COLORS[i % LINE_COLORS.length] }}
                    />
                    <span className="truncate">{w.lemma}</span>
                  </span>
                ))}
              </div>
            ) : null
          }
        >
          <LinePlot
            title="Priority pressure"
            yMin={0}
            yMax={100}
            empty="Mechanic weights appear after the first credit-assignment events."
            series={weights
              .filter((w) => w.points.length > 0)
              .map((w, i) => ({
                name: w.lemma,
                color: LINE_COLORS[i % LINE_COLORS.length],
                values: w.points.map((p) => p.dynamic_weight),
                labels: w.points.map((_, idx) => `e${idx + 1}`),
              }))}
          />
        </ChartCard>
      </div>
    </div>
  );
}
