import type { NodeCategory } from "@/lib/types";
import {
  CONFIG_NODE_CATEGORIES,
  GRAMMAR_CATEGORY_OPTIONS,
  GUARDRAIL_RANGES,
  LEXICON_NODE_CATEGORIES,
} from "@/lib/config-ux";
import { projectProbabilitiesWithGuardrails } from "@/lib/engine/weighting";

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
  enabled?: boolean;
}

export type TimelineEventType = "error" | "mastered" | "manual" | "enabled" | "disabled";

export interface TimelineEvent {
  id?: number;
  node_id: string;
  created_at: string;
  dynamic_weight: number;
  event_type?: TimelineEventType;
}

export interface TimelinePoint {
  t: number;
  weight: number;
}

export interface ToggleMarker {
  t: number;
  added: string[];
  removed: string[];
}

export interface TimelineSeries {
  id: string;
  label: string;
  category: NodeCategory;
  points: TimelinePoint[];
  markers: ToggleMarker[];
}

export interface SequenceUpdate {
  node_id: string;
  weight: number;
  event_type?: TimelineEventType;
}

export interface SequenceStep {
  index: number;
  tMs: number;
  updates: Array<SequenceUpdate>;
  toggles: Array<{ node_id: string; enabled: boolean; weight: number }>;
}

export type DrillStep = SequenceStep;

export interface AnalyticsTimeline {
  nodes: TimelineNode[];
  events: TimelineEvent[];
  floorPct?: number;
  ceilingPct?: number;
}

export function analyticsPageBlurb(): string {
  return "Each drill is one step. Lines are how likely a concept is to appear, from Low (known topics) to High (focus on weak topics). Only a miss pushes a line up; a clean streak pulls it down. + / − mark Grammar and Lexicon toggles.";
}

export function isToggleEvent(event: TimelineEvent): boolean {
  return event.event_type === "enabled" || event.event_type === "disabled";
}

export function familyForCategory(category: NodeCategory): AnalyticsFamily {
  return (CONFIG_NODE_CATEGORIES as readonly string[]).includes(category) ? "grammar" : "lexicon";
}

export function categoriesForFamily(
  family: AnalyticsFamily
): ReadonlyArray<{ key: NodeCategory; label: string }> {
  return family === "grammar" ? GRAMMAR_CATEGORY_OPTIONS : LEXICON_CATEGORY_OPTIONS;
}

/** Low / Medium / High on the Focus on weak topics scale: 0 green, 50 yellow, 100 red. */
export const WEIGHT_AXIS_TICK_COLORS = {
  low: "#34d399",
  mid: "#fbbf24",
  high: "#f87171",
} as const;

export const FOCUS_AXIS_TICKS = [
  { value: 0, label: "Low" },
  { value: 50, label: "Medium" },
  { value: 100, label: "High" },
] as const;

export function weightAxisTickColor(tick: number): string {
  if (tick <= 0) return WEIGHT_AXIS_TICK_COLORS.low;
  if (tick >= 100) return WEIGHT_AXIS_TICK_COLORS.high;
  return WEIGHT_AXIS_TICK_COLORS.mid;
}

const DEFAULT_WEIGHT = 50;

export function selectionChancesPct(
  weights: number[],
  floorPct: number,
  ceilingPct: number
): number[] {
  if (weights.length === 0) return [];
  return projectProbabilitiesWithGuardrails(
    weights.map((weight) => Math.max(1, weight)),
    floorPct,
    ceilingPct
  ).map((p) => Number((p * 100).toFixed(1)));
}

/** Map a concept's chance% onto 0–100 between the known-topic floor and the weak-topic ceiling. */
export function remapChanceToFocusAxis(
  chancePct: number,
  floorPct: number,
  ceilingPct: number
): number {
  const span = Math.max(1, ceilingPct - floorPct);
  const t = (chancePct - floorPct) / span;
  return Number((Math.max(0, Math.min(100, t * 100))).toFixed(1));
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

export function stepsInRange(
  events: TimelineEvent[],
  startMs: number,
  endMs: number
): SequenceStep[] {
  const batches: Array<{
    tMs: number;
    updates: Array<SequenceUpdate>;
    toggles: Array<{ node_id: string; enabled: boolean; weight: number }>;
  }> = [];
  for (const event of sortEvents(events)) {
    const tMs = eventTimeMs(event.created_at);
    if (tMs < startMs || tMs > endMs) continue;
    const last = batches[batches.length - 1];
    const bucket =
      last && last.tMs === tMs
        ? last
        : { tMs, updates: [], toggles: [] };
    if (!last || last.tMs !== tMs) batches.push(bucket);
    if (isToggleEvent(event)) {
      bucket.toggles.push({
        node_id: event.node_id,
        enabled: event.event_type === "enabled",
        weight: event.dynamic_weight,
      });
    } else {
      bucket.updates.push({
        node_id: event.node_id,
        weight: event.dynamic_weight,
        event_type: event.event_type,
      });
    }
  }
  return batches.map((batch, index) => ({
    index,
    tMs: batch.tMs,
    updates: batch.updates,
    toggles: batch.toggles,
  }));
}

export function drillsInRange(
  events: TimelineEvent[],
  startMs: number,
  endMs: number
): SequenceStep[] {
  return stepsInRange(events, startMs, endMs);
}

function lastWeightBefore(
  events: TimelineEvent[],
  nodeId: string,
  startMs: number
): number | null {
  let last: number | null = null;
  let lastT = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    if (event.node_id !== nodeId || isToggleEvent(event)) continue;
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

function enabledAtWindowStart(
  nodes: TimelineNode[],
  events: TimelineEvent[],
  nodeIds: Set<string>,
  startMs: number
): Map<string, boolean> {
  const enabled = new Map<string, boolean>();
  for (const node of nodes) {
    if (!nodeIds.has(node.node_id)) continue;
    enabled.set(node.node_id, node.enabled !== false);
  }
  for (const event of [...sortEvents(events)].reverse()) {
    if (!isToggleEvent(event) || !nodeIds.has(event.node_id)) continue;
    const t = eventTimeMs(event.created_at);
    if (t < startMs) break;
    enabled.set(event.node_id, event.event_type === "disabled");
  }
  return enabled;
}

function seriesFromSequence(params: {
  id: string;
  label: string;
  category: NodeCategory;
  nodeIds: Set<string>;
  nodes: TimelineNode[];
  events: TimelineEvent[];
  steps: SequenceStep[];
  startMs: number;
  lemmaById: Map<string, string>;
  floorPct: number;
  ceilingPct: number;
}): TimelineSeries | null {
  if (params.steps.length === 0) return null;
  const peers = params.nodes.filter((node) => node.category === params.category);
  const peerIds = new Set(peers.map((node) => node.node_id));
  const enabled = enabledAtWindowStart(params.nodes, params.events, peerIds, params.startMs);
  const lastWeight = new Map<string, number>();
  const practiced = new Set<string>();

  for (const node of peers) {
    const carry = lastWeightBefore(params.events, node.node_id, params.startMs);
    lastWeight.set(node.node_id, carry ?? DEFAULT_WEIGHT);
    if (carry !== null && params.nodeIds.has(node.node_id) && enabled.get(node.node_id)) {
      practiced.add(node.node_id);
    }
  }

  const focusOf = (): number => {
    const enabledPeers = peers.filter((node) => enabled.get(node.node_id) !== false);
    if (enabledPeers.length === 0) return 0;
    const chances = selectionChancesPct(
      enabledPeers.map((node) => lastWeight.get(node.node_id) ?? DEFAULT_WEIGHT),
      params.floorPct,
      params.ceilingPct
    );
    const chanceById = new Map(enabledPeers.map((node, index) => [node.node_id, chances[index] ?? 0]));
    const plotted = [...practiced].filter((id) => enabled.get(id) !== false);
    const ids = plotted.length > 0 ? plotted : enabledPeers.map((node) => node.node_id);
    const values = ids
      .filter((id) => params.nodeIds.has(id) || plotted.length === 0)
      .map((id) =>
        remapChanceToFocusAxis(chanceById.get(id) ?? 0, params.floorPct, params.ceilingPct)
      );
    if (values.length === 0) return 0;
    return Number(mean(values).toFixed(1));
  };

  const startedWithPractice = practiced.size > 0;
  const points: TimelinePoint[] = [];
  const markers: ToggleMarker[] = [];
  let displayed = focusOf();
  const emit = (x: number) => {
    points.push({ t: x, weight: displayed });
  };
  emit(0);

  params.steps.forEach((step, index) => {
    const added: string[] = [];
    const removed: string[] = [];
    for (const toggle of step.toggles) {
      if (!peerIds.has(toggle.node_id)) continue;
      enabled.set(toggle.node_id, toggle.enabled);
      if (toggle.enabled) {
        if (!lastWeight.has(toggle.node_id)) lastWeight.set(toggle.node_id, toggle.weight || DEFAULT_WEIGHT);
        added.push(params.lemmaById.get(toggle.node_id) ?? toggle.node_id);
      } else {
        practiced.delete(toggle.node_id);
        removed.push(params.lemmaById.get(toggle.node_id) ?? toggle.node_id);
      }
    }
    const seriesUpdates = step.updates.filter((update) => params.nodeIds.has(update.node_id));
    for (const update of step.updates) {
      if (!peerIds.has(update.node_id)) continue;
      lastWeight.set(update.node_id, update.weight);
      if (params.nodeIds.has(update.node_id) && enabled.get(update.node_id) !== false) {
        practiced.add(update.node_id);
      }
    }
    const actual = focusOf();
    const hadError = seriesUpdates.some((update) => update.event_type === "error");
    const hadMastery = seriesUpdates.some(
      (update) => update.event_type === "mastered" || update.event_type === undefined
    );
    if (hadError) displayed = actual;
    else if (hadMastery) displayed = Math.min(displayed, actual);
    const x = index + 1;
    emit(x);
    if (added.length > 0 || removed.length > 0) {
      markers.push({
        t: x,
        added: [...new Set(added)].sort((a, b) => a.localeCompare(b)),
        removed: [...new Set(removed)].sort((a, b) => a.localeCompare(b)),
      });
    }
  });

  const hadActivity = params.steps.some(
    (step) =>
      step.updates.some((update) => params.nodeIds.has(update.node_id)) ||
      step.toggles.some((toggle) => params.nodeIds.has(toggle.node_id))
  );
  if (!startedWithPractice && !hadActivity) return null;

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
  steps?: SequenceStep[];
  drills?: SequenceStep[];
  maxSeries?: number;
}): TimelineSeries[] {
  const nodes = params.timeline.nodes.filter((node) => {
    if (node.family !== params.family) return false;
    if (params.category !== "all" && node.category !== params.category) return false;
    return true;
  });
  if (nodes.length === 0) return [];

  const events = sortEvents(params.timeline.events);
  const steps = params.steps ?? params.drills ?? stepsInRange(events, params.startMs, params.endMs);
  const maxSeries = params.maxSeries ?? DEFAULT_MAX_SERIES;
  const lemmaById = new Map(params.timeline.nodes.map((node) => [node.node_id, node.lemma]));
  const floorPct = params.timeline.floorPct ?? GUARDRAIL_RANGES.floorPct.default;
  const ceilingPct = params.timeline.ceilingPct ?? GUARDRAIL_RANGES.ceilingPct.default;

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
          nodes: params.timeline.nodes,
          events,
          steps,
          startMs: params.startMs,
          lemmaById,
          floorPct,
          ceilingPct,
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
        nodes: params.timeline.nodes,
        events,
        steps,
        startMs: params.startMs,
        lemmaById,
        floorPct,
        ceilingPct,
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
      const markers = (item.markers ?? []).filter((marker) => marker.t >= startMs && marker.t <= endMs);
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

export function sequenceEnd(drillCount: number): number {
  return Math.max(1, drillCount);
}

export function formatPlayheadDrill(x: number | null, drillCount: number): string | null {
  return formatPlayheadStep(x, drillCount, []);
}

export function formatPlayheadStep(
  x: number | null,
  stepCount: number,
  steps: SequenceStep[] = []
): string | null {
  if (x === null || stepCount <= 0) return null;
  const step = clampIndex(Math.round(x), 0, stepCount);
  if (step === 0) return "Start of this range";
  const row = steps[step - 1];
  if (row && row.toggles.length > 0 && row.updates.length === 0) {
    return "Grammar / Lexicon toggle";
  }
  const drillNumber = steps.length
    ? steps.slice(0, step).filter((item) => item.updates.length > 0).length
    : step;
  const drillTotal = steps.length
    ? steps.filter((item) => item.updates.length > 0).length
    : stepCount;
  if (drillNumber <= 0) return "Grammar / Lexicon toggle";
  return `Drill ${drillNumber} of ${drillTotal}`;
}

export function topicsAtSequenceX(
  steps: SequenceStep[],
  x: number | null,
  lemmaById: Map<string, string>,
  allowedNodeIds?: Set<string>
): string[] {
  if (x === null || steps.length === 0) return [];
  const stepIndex = Math.round(x) - 1;
  if (stepIndex < 0 || stepIndex >= steps.length) return [];
  const step = steps[stepIndex];
  const allowed = (id: string) => !allowedNodeIds || allowedNodeIds.has(id);
  const toggleLabels = step.toggles
    .filter((toggle) => allowed(toggle.node_id))
    .map((toggle) => {
      const name = lemmaById.get(toggle.node_id) ?? toggle.node_id;
      return toggle.enabled ? `+ ${name}` : `− ${name}`;
    });
  if (toggleLabels.length > 0) {
    return [...new Set(toggleLabels)].sort((a, b) => a.localeCompare(b));
  }
  const ids = step.updates.map((update) => update.node_id).filter(allowed);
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
