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

export interface TopicChangeMarker {
  t: number;
  weight: number;
  added: string[];
  removed: string[];
}

export interface TimelineSeries {
  id: string;
  label: string;
  category: NodeCategory;
  points: TimelinePoint[];
  markers: TopicChangeMarker[];
}

export interface AnalyticsTimeline {
  nodes: TimelineNode[];
  events: TimelineEvent[];
}

export function analyticsPageBlurb(): string {
  return "How adaptive priority moves after each miss or clean answer. Each line is the topics in that group that were in the drill, so a clean streak should cool the line.";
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

/** One point per drill: mean weight of the topics in this series that were in that drill. */
function drillBatches(
  events: TimelineEvent[],
  nodeIds: Set<string>
): Array<{ t: number; weight: number; nodeIds: string[] }> {
  const batches: Array<{ t: number; weights: number[]; nodeIds: string[] }> = [];
  for (const event of events) {
    if (!nodeIds.has(event.node_id)) continue;
    const t = eventTimeMs(event.created_at);
    const last = batches[batches.length - 1];
    if (last && last.t === t) {
      last.weights.push(event.dynamic_weight);
      last.nodeIds.push(event.node_id);
    } else {
      batches.push({ t, weights: [event.dynamic_weight], nodeIds: [event.node_id] });
    }
  }
  return batches.map((batch) => ({
    t: batch.t,
    weight: mean(batch.weights),
    nodeIds: batch.nodeIds,
  }));
}

function labelsFor(ids: string[], lemmaById: Map<string, string>): string[] {
  return [...new Set(ids.map((id) => lemmaById.get(id) ?? id))].sort((a, b) => a.localeCompare(b));
}

function seriesFromWeights(params: {
  id: string;
  label: string;
  category: NodeCategory;
  nodeIds: Set<string>;
  events: TimelineEvent[];
  startMs: number;
  endMs: number;
  lemmaById: Map<string, string>;
}): TimelineSeries | null {
  const points: TimelinePoint[] = [];
  const markers: TopicChangeMarker[] = [];

  const emit = (t: number, weight: number) => {
    const rounded = Number(weight.toFixed(1));
    const prev = points[points.length - 1];
    if (prev && prev.t === t) {
      prev.weight = rounded;
      return;
    }
    points.push({ t, weight: rounded });
  };

  let carry: number | null = null;
  let prevIds: Set<string> | null = null;
  for (const batch of drillBatches(params.events, params.nodeIds)) {
    const current = new Set(batch.nodeIds);
    if (batch.t < params.startMs) {
      carry = batch.weight;
      prevIds = current;
      continue;
    }
    if (batch.t > params.endMs) break;
    if (points.length === 0 && carry !== null) emit(params.startMs, carry);
    emit(batch.t, batch.weight);
    if (prevIds) {
      const added = labelsFor(
        [...current].filter((id) => !prevIds!.has(id)),
        params.lemmaById
      );
      const removed = labelsFor(
        [...prevIds].filter((id) => !current.has(id)),
        params.lemmaById
      );
      if (added.length > 0 || removed.length > 0) {
        markers.push({
          t: batch.t,
          weight: Number(batch.weight.toFixed(1)),
          added,
          removed,
        });
      }
    }
    prevIds = current;
  }

  if (points.length === 0 && carry !== null) emit(params.startMs, carry);
  if (points.length === 0) return null;
  const last = points[points.length - 1];
  if (last.t < params.endMs) emit(params.endMs, last.weight);
  return {
    id: params.id,
    label: params.label,
    category: params.category,
    points,
    markers,
  };
}

const DEFAULT_MAX_SERIES = 8;

export function buildDynamicWeightSeries(params: {
  timeline: AnalyticsTimeline;
  family: AnalyticsFamily;
  category: NodeCategory | "all";
  startMs: number;
  endMs: number;
  maxSeries?: number;
}): TimelineSeries[] {
  const nodes = params.timeline.nodes.filter((node) => {
    if (node.family !== params.family) return false;
    if (params.category !== "all" && node.category !== params.category) return false;
    return true;
  });
  if (nodes.length === 0) return [];

  const events = sortEvents(params.timeline.events);
  const maxSeries = params.maxSeries ?? DEFAULT_MAX_SERIES;
  const lemmaById = new Map(params.timeline.nodes.map((node) => [node.node_id, node.lemma]));

  if (params.category === "all") {
    return categoriesForFamily(params.family)
      .map((option) => {
        const nodeIds = new Set(
          nodes.filter((node) => node.category === option.key).map((node) => node.node_id)
        );
        if (nodeIds.size === 0) return null;
        return seriesFromWeights({
          id: option.key,
          label: option.label,
          category: option.key,
          nodeIds,
          events,
          startMs: params.startMs,
          endMs: params.endMs,
          lemmaById,
        });
      })
      .filter((series): series is TimelineSeries => Boolean(series));
  }

  const ranked = nodes
    .map((node) => {
      const series = seriesFromWeights({
        id: node.node_id,
        label: node.lemma,
        category: node.category,
        nodeIds: new Set([node.node_id]),
        events,
        startMs: params.startMs,
        endMs: params.endMs,
        lemmaById,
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
      const markers = (item.markers ?? []).filter((m) => m.t >= startMs && m.t <= endMs);
      if (kept.length === 0) {
        const lastBefore = [...points].reverse().find((p) => p.t <= startMs);
        if (!lastBefore) return null;
        return {
          ...item,
          points: [
            { t: startMs, weight: lastBefore.weight },
            { t: endMs, weight: lastBefore.weight },
          ],
          markers,
        };
      }
      if (kept[kept.length - 1].t < endMs) {
        kept.push({ t: endMs, weight: kept[kept.length - 1].weight });
      }
      return { ...item, points: kept, markers };
    })
    .filter((item): item is TimelineSeries => Boolean(item));
}

export function topicChangesNear(
  series: TimelineSeries[],
  t: number | null,
  spanMs: number,
  hidden?: Set<string>
): Array<{ seriesId: string; seriesLabel: string; marker: TopicChangeMarker }> {
  if (t === null) return [];
  const threshold = Math.max(30_000, spanMs * 0.02);
  const nearby: Array<{ seriesId: string; seriesLabel: string; marker: TopicChangeMarker }> = [];
  for (const item of series) {
    if (hidden?.has(item.id)) continue;
    let best: TopicChangeMarker | null = null;
    let bestDist = Infinity;
    for (const marker of item.markers ?? []) {
      const dist = Math.abs(marker.t - t);
      if (dist <= threshold && dist < bestDist) {
        best = marker;
        bestDist = dist;
      }
    }
    if (best) {
      nearby.push({ seriesId: item.id, seriesLabel: item.label, marker: best });
    }
  }
  return nearby;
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

const DAY_MS = 36 * 60 * 60 * 1000;

function usesClockTicks(range: AnalyticsTimeRange, spanMs?: number): boolean {
  return range === "today" || (spanMs !== undefined && spanMs < DAY_MS);
}

export function formatTimelineTick(
  ms: number,
  range: AnalyticsTimeRange,
  spanMs?: number
): string {
  const d = new Date(ms);
  if (usesClockTicks(range, spanMs)) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  if (range === "all") {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function uniqueTimeTicks(
  startMs: number,
  endMs: number,
  range: AnalyticsTimeRange
): number[] {
  const spanMs = Math.max(0, endMs - startMs);
  const raw = [startMs, startMs + spanMs / 2, endMs];
  const ticks: number[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    const label = formatTimelineTick(t, range, spanMs);
    if (seen.has(label)) continue;
    seen.add(label);
    ticks.push(t);
  }
  return ticks.length > 0 ? ticks : [startMs];
}

export function formatPlayheadTime(
  ms: number,
  range: AnalyticsTimeRange,
  spanMs?: number
): string {
  const d = new Date(ms);
  if (usesClockTicks(range, spanMs)) {
    return d.toLocaleString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
