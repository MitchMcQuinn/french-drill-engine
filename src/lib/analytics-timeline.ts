import type { NodeCategory } from "@/lib/types";
import {
  CONFIG_NODE_CATEGORIES,
  GRAMMAR_CATEGORY_OPTIONS,
  LEXICON_NODE_CATEGORIES,
} from "@/lib/config-ux";

export const ANALYTICS_TIME_RANGES = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "all", label: "All time" },
] as const;

export type AnalyticsTimeRange = (typeof ANALYTICS_TIME_RANGES)[number]["id"];

export const ANALYTICS_FAMILIES = [
  { id: "grammar", label: "Grammar" },
  { id: "lexicon", label: "Lexicon" },
] as const;

export type AnalyticsFamily = (typeof ANALYTICS_FAMILIES)[number]["id"];

const LEXICON_CATEGORY_OPTIONS: ReadonlyArray<{ key: NodeCategory; label: string }> = [
  { key: "verb", label: "Verbs" },
  { key: "noun", label: "Nouns" },
  { key: "adjective", label: "Adjectives" },
  { key: "adverb", label: "Adverbs" },
  { key: "determiner", label: "Determiners" },
  { key: "pronoun", label: "Pronouns" },
  { key: "preposition", label: "Prepositions" },
];

export interface TimelineNode {
  node_id: string;
  category: NodeCategory;
  lemma: string;
  family: AnalyticsFamily;
  current_weight: number;
}

export interface TimelineEvent {
  id?: number;
  node_id: string;
  created_at: string;
  dynamic_weight: number;
}

export interface TimelinePoint {
  t: number;
  weight: number;
}

export interface TimelineSeries {
  id: string;
  label: string;
  category: NodeCategory;
  points: TimelinePoint[];
}

export interface DrillStep {
  index: number;
  tMs: number;
  updates: Array<{ node_id: string; weight: number }>;
}

export interface AnalyticsTimeline {
  nodes: TimelineNode[];
  events: TimelineEvent[];
}

export function analyticsPageBlurb(): string {
  return "Each drill in this range is one step across the chart. Lines are the running priority of topics you’ve practiced — down toward green is better.";
}

export function familyForCategory(category: NodeCategory): AnalyticsFamily {
  return (CONFIG_NODE_CATEGORIES as readonly string[]).includes(category) ? "grammar" : "lexicon";
}

export function categoriesForFamily(
  family: AnalyticsFamily
): ReadonlyArray<{ key: NodeCategory; label: string }> {
  return family === "grammar" ? GRAMMAR_CATEGORY_OPTIONS : LEXICON_CATEGORY_OPTIONS;
}

/** Lower adaptive priority is the preferred direction: 0 green, 50 yellow, 100 red. */
export const WEIGHT_AXIS_TICK_COLORS = {
  low: "#34d399",
  mid: "#fbbf24",
  high: "#f87171",
} as const;

export function weightAxisTickColor(tick: number): string {
  if (tick <= 0) return WEIGHT_AXIS_TICK_COLORS.low;
  if (tick >= 100) return WEIGHT_AXIS_TICK_COLORS.high;
  return WEIGHT_AXIS_TICK_COLORS.mid;
}

export function categoryLabel(category: NodeCategory): string {
  const match = [...GRAMMAR_CATEGORY_OPTIONS, ...LEXICON_CATEGORY_OPTIONS].find(
    (option) => option.key === category
  );
  return match?.label ?? category;
}

export function eventTimeMs(iso: string): number {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

export function timeRangeBounds(
  range: AnalyticsTimeRange,
  now: Date,
  earliestEventMs?: number
): { startMs: number; endMs: number } {
  const endMs = now.getTime();
  if (range === "all") {
    const startMs = earliestEventMs ?? endMs;
    return { startMs: Math.min(startMs, endMs), endMs };
  }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === "week") {
    const day = start.getDay();
    const mondayOffset = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - mondayOffset);
  } else if (range === "month") {
    start.setDate(1);
  }
  return { startMs: start.getTime(), endMs };
}

function sortEvents(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => {
    const ta = eventTimeMs(a.created_at);
    const tb = eventTimeMs(b.created_at);
    if (ta !== tb) return ta - tb;
    return (a.id ?? 0) - (b.id ?? 0);
  });
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

const DEFAULT_WEIGHT = 50;

export function drillsInRange(
  events: TimelineEvent[],
  startMs: number,
  endMs: number
): DrillStep[] {
  const batches: Array<{ tMs: number; updates: Array<{ node_id: string; weight: number }> }> = [];
  for (const event of sortEvents(events)) {
    const tMs = eventTimeMs(event.created_at);
    if (tMs < startMs || tMs > endMs) continue;
    const last = batches[batches.length - 1];
    if (last && last.tMs === tMs) {
      last.updates.push({ node_id: event.node_id, weight: event.dynamic_weight });
    } else {
      batches.push({
        tMs,
        updates: [{ node_id: event.node_id, weight: event.dynamic_weight }],
      });
    }
  }
  return batches.map((batch, index) => ({
    index,
    tMs: batch.tMs,
    updates: batch.updates,
  }));
}

function lastWeightBefore(
  events: TimelineEvent[],
  nodeId: string,
  startMs: number
): number | null {
  let last: number | null = null;
  let lastT = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    if (event.node_id !== nodeId) continue;
    const t = eventTimeMs(event.created_at);
    if (t < startMs && t >= lastT) {
      lastT = t;
      last = event.dynamic_weight;
    }
  }
  return last;
}

function labelsFor(ids: string[], lemmaById: Map<string, string>): string[] {
  return [...new Set(ids.map((id) => lemmaById.get(id) ?? id))].sort((a, b) => a.localeCompare(b));
}

function seriesFromSequence(params: {
  id: string;
  label: string;
  category: NodeCategory;
  nodeIds: Set<string>;
  events: TimelineEvent[];
  drills: DrillStep[];
  startMs: number;
  includeCarryOnly: boolean;
}): TimelineSeries | null {
  if (params.drills.length === 0) return null;
  const lastWeight = new Map<string, number>();
  const appears = new Set<string>();
  for (const drill of params.drills) {
    for (const update of drill.updates) {
      if (params.nodeIds.has(update.node_id)) appears.add(update.node_id);
    }
  }
  for (const nodeId of params.nodeIds) {
    const carry = lastWeightBefore(params.events, nodeId, params.startMs);
    if (appears.has(nodeId)) {
      lastWeight.set(nodeId, carry ?? DEFAULT_WEIGHT);
    } else if (params.includeCarryOnly && carry !== null) {
      lastWeight.set(nodeId, carry);
    }
  }
  if (lastWeight.size === 0) return null;

  const points: TimelinePoint[] = [];
  const emit = (x: number) => {
    points.push({ t: x, weight: Number(mean([...lastWeight.values()]).toFixed(1)) });
  };
  emit(0);
  params.drills.forEach((drill, index) => {
    for (const update of drill.updates) {
      if (!params.nodeIds.has(update.node_id)) continue;
      lastWeight.set(update.node_id, update.weight);
    }
    emit(index + 1);
  });
  return {
    id: params.id,
    label: params.label,
    category: params.category,
    points,
  };
}

const DEFAULT_MAX_SERIES = 8;

export function buildDynamicWeightSeries(params: {
  timeline: AnalyticsTimeline;
  family: AnalyticsFamily;
  category: NodeCategory | "all";
  startMs: number;
  endMs: number;
  drills?: DrillStep[];
  maxSeries?: number;
}): TimelineSeries[] {
  const nodes = params.timeline.nodes.filter((node) => {
    if (node.family !== params.family) return false;
    if (params.category !== "all" && node.category !== params.category) return false;
    return true;
  });
  if (nodes.length === 0) return [];

  const events = sortEvents(params.timeline.events);
  const drills = params.drills ?? drillsInRange(events, params.startMs, params.endMs);
  const maxSeries = params.maxSeries ?? DEFAULT_MAX_SERIES;

  if (params.category === "all") {
    return categoriesForFamily(params.family)
      .map((option) => {
        const nodeIds = new Set(
          nodes.filter((node) => node.category === option.key).map((node) => node.node_id)
        );
        if (nodeIds.size === 0) return null;
        return seriesFromSequence({
          id: option.key,
          label: option.label,
          category: option.key,
          nodeIds,
          events,
          drills,
          startMs: params.startMs,
          includeCarryOnly: false,
        });
      })
      .filter((series): series is TimelineSeries => Boolean(series));
  }

  const ranked = nodes
    .map((node) => {
      const series = seriesFromSequence({
        id: node.node_id,
        label: node.lemma,
        category: node.category,
        nodeIds: new Set([node.node_id]),
        events,
        drills,
        startMs: params.startMs,
        includeCarryOnly: true,
      });
      if (!series) return null;
      const weights = series.points.map((p) => p.weight);
      const swing = Math.max(...weights) - Math.min(...weights);
      const latest = weights[weights.length - 1] ?? 0;
      return { series, swing, latest };
    })
    .filter((row): row is { series: TimelineSeries; swing: number; latest: number } => Boolean(row))
    .sort((a, b) => {
      if (b.swing !== a.swing) return b.swing - a.swing;
      if (b.latest !== a.latest) return b.latest - a.latest;
      return a.series.label.localeCompare(b.series.label);
    });

  return ranked.slice(0, maxSeries).map((row) => row.series);
}

export function clipSeriesToWindow(
  series: TimelineSeries[],
  startMs: number,
  endMs: number
): TimelineSeries[] {
  return series
    .map((item) => {
      const points = item.points;
      if (points.length === 0) return null;
      const kept: TimelinePoint[] = [];
      for (let i = 0; i < points.length; i += 1) {
        const point = points[i];
        const prev = points[i - 1];
        if (point.t < startMs) continue;
        if (point.t > endMs) {
          if (prev && kept.length === 0) kept.push({ t: startMs, weight: prev.weight });
          else if (kept.length > 0 && kept[kept.length - 1].t < endMs) {
            kept.push({ t: endMs, weight: prev ? prev.weight : point.weight });
          }
          break;
        }
        if (kept.length === 0 && prev && prev.t < startMs) {
          kept.push({ t: startMs, weight: prev.weight });
        }
        kept.push(point);
      }
      if (kept.length === 0) {
        const lastBefore = [...points].reverse().find((p) => p.t <= startMs);
        if (!lastBefore) return null;
        return {
          ...item,
          points: [
            { t: startMs, weight: lastBefore.weight },
            { t: endMs, weight: lastBefore.weight },
          ],
        };
      }
      if (kept[kept.length - 1].t < endMs) {
        kept.push({ t: endMs, weight: kept[kept.length - 1].weight });
      }
      return { ...item, points: kept };
    })
    .filter((item): item is TimelineSeries => Boolean(item));
}

export function sequenceEnd(drillCount: number): number {
  return Math.max(1, drillCount);
}

export function formatPlayheadDrill(x: number | null, drillCount: number): string | null {
  if (x === null || drillCount <= 0) return null;
  const step = clampIndex(Math.round(x), 0, drillCount);
  if (step === 0) return "Start of this range";
  return `Drill ${step} of ${drillCount}`;
}

export function topicsAtSequenceX(
  drills: DrillStep[],
  x: number | null,
  lemmaById: Map<string, string>,
  allowedNodeIds?: Set<string>
): string[] {
  if (x === null || drills.length === 0) return [];
  const drillIndex = Math.round(x) - 1;
  if (drillIndex < 0 || drillIndex >= drills.length) return [];
  const ids = drills[drillIndex].updates
    .map((update) => update.node_id)
    .filter((id) => !allowedNodeIds || allowedNodeIds.has(id));
  return labelsFor(ids, lemmaById);
}

function clampIndex(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function seriesValueAt(series: TimelineSeries, t: number): number | null {
  if (series.points.length === 0) return null;
  if (t < series.points[0].t) return series.points[0].weight;
  let latest = series.points[0].weight;
  for (const point of series.points) {
    if (point.t > t) break;
    latest = point.weight;
  }
  return latest;
}

export function sequenceAxisLabels(): { start: string; end: string } {
  return { start: "Earlier", end: "Later" };
}
