import { getNounMeta } from "@/lib/engine/constraints";
import { normalizeFrenchSurface } from "@/lib/llm/visible-complement";
import type { NodeRecord, RollResult } from "@/lib/types";

export type PhraseGlossCategory = "noun" | "adjective" | "adverb";

export type PhraseGlossTarget = {
  id: string;
  gloss: string;
  category: PhraseGlossCategory;
  /** Surface forms that may appear in the cloze (lemma, plural, agreement forms). */
  surfaces: string[];
};

export type PhraseGlossSegment =
  | { kind: "text"; text: string }
  | { kind: "gloss"; text: string; gloss: string; targetId: string; category: PhraseGlossCategory };

/** English gloss from lexicon metadata — no translation pipeline. */
export function practiceNodeGloss(
  node: { metadata?: Record<string, unknown> | null } | null | undefined
): string | null {
  const raw = node?.metadata?.gloss;
  if (typeof raw !== "string") return null;
  const gloss = raw.trim();
  return gloss.length > 0 ? gloss : null;
}

function uniqueSurfaces(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim() ?? "";
    if (!trimmed) continue;
    const key = normalizeFrenchSurface(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function adjectiveSurfaces(node: NodeRecord): string[] {
  const m = node.metadata ?? {};
  return uniqueSurfaces([
    node.lemma,
    typeof m.feminine === "string" ? m.feminine : null,
    typeof m.plural_m === "string" ? m.plural_m : null,
    typeof m.plural_f === "string" ? m.plural_f : null,
  ]);
}

function nounSurfaces(node: NodeRecord): string[] {
  const plural = getNounMeta(node).plural_form;
  return uniqueSurfaces([node.lemma, plural]);
}

function adverbSurfaces(node: NodeRecord): string[] {
  return uniqueSurfaces([node.lemma]);
}

/** Build tap-to-translate targets from the current roll's content words. */
export function buildPhraseGlossTargets(roll: RollResult | null | undefined): PhraseGlossTarget[] {
  if (!roll) return [];
  const targets: PhraseGlossTarget[] = [];

  if (roll.complement_noun) {
    const gloss = practiceNodeGloss(roll.complement_noun);
    if (gloss) {
      targets.push({
        id: roll.complement_noun.node_id,
        gloss,
        category: "noun",
        surfaces: nounSurfaces(roll.complement_noun),
      });
    }
  }

  if (roll.modifier_adjective) {
    const gloss = practiceNodeGloss(roll.modifier_adjective);
    if (gloss) {
      targets.push({
        id: roll.modifier_adjective.node_id,
        gloss,
        category: "adjective",
        surfaces: adjectiveSurfaces(roll.modifier_adjective),
      });
    }
  }

  if (roll.modifier_adverb) {
    const gloss = practiceNodeGloss(roll.modifier_adverb);
    if (gloss) {
      targets.push({
        id: roll.modifier_adverb.node_id,
        gloss,
        category: "adverb",
        surfaces: adverbSurfaces(roll.modifier_adverb),
      });
    }
  }

  return targets.filter((t) => t.surfaces.length > 0);
}

type SurfaceHit = {
  start: number;
  end: number;
  target: PhraseGlossTarget;
};

function splitLeadingTrailingPunct(token: string): {
  lead: string;
  core: string;
  trail: string;
} {
  const match = token.match(/^([«»""(\[{]*)(.*?)([»"")\].!?,;:…}]*)$/u);
  if (!match) return { lead: "", core: token, trail: "" };
  return { lead: match[1] ?? "", core: match[2] ?? token, trail: match[3] ?? "" };
}

function contentTokenWindows(
  tokens: string[]
): Array<{ start: number; end: number; cores: string[]; displayStart: number; displayEnd: number }> {
  const contentIndexes: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\s+$/.test(tokens[i]!)) contentIndexes.push(i);
  }

  const windows: Array<{
    start: number;
    end: number;
    cores: string[];
    displayStart: number;
    displayEnd: number;
  }> = [];

  for (let i = 0; i < contentIndexes.length; i++) {
    for (let j = i; j < contentIndexes.length; j++) {
      const indexes = contentIndexes.slice(i, j + 1);
      const cores: string[] = [];
      let contiguous = true;
      for (let k = 0; k < indexes.length; k++) {
        const idx = indexes[k]!;
        if (k > 0) {
          const prev = indexes[k - 1]!;
          // Only allow whitespace between content tokens in a multi-word window.
          for (let m = prev + 1; m < idx; m++) {
            if (!/^\s+$/.test(tokens[m]!)) {
              contiguous = false;
              break;
            }
          }
        }
        if (!contiguous) break;
        const { core } = splitLeadingTrailingPunct(tokens[idx]!);
        if (!core) {
          contiguous = false;
          break;
        }
        cores.push(core);
      }
      if (!contiguous || cores.length === 0) continue;
      const firstIdx = indexes[0]!;
      const lastIdx = indexes[indexes.length - 1]!;
      const first = splitLeadingTrailingPunct(tokens[firstIdx]!);
      const last = splitLeadingTrailingPunct(tokens[lastIdx]!);
      windows.push({
        start: firstIdx,
        end: lastIdx,
        cores,
        displayStart: first.lead.length,
        displayEnd: tokens[lastIdx]!.length - last.trail.length,
      });
    }
  }
  return windows;
}

/**
 * Annotate a French phrase so noun / adjective / adverb surfaces become
 * glossable segments. Longer surfaces win (e.g. « hier soir » over « hier »).
 */
export function annotatePhraseGlosses(
  text: string,
  targets: PhraseGlossTarget[]
): PhraseGlossSegment[] {
  if (!text || targets.length === 0) {
    return text ? [{ kind: "text", text }] : [];
  }

  const surfaceIndex: Array<{ key: string; target: PhraseGlossTarget; tokenCount: number }> = [];
  for (const target of targets) {
    for (const surface of target.surfaces) {
      const key = normalizeFrenchSurface(surface);
      if (!key) continue;
      surfaceIndex.push({
        key,
        target,
        tokenCount: key.split(" ").filter(Boolean).length,
      });
    }
  }
  surfaceIndex.sort((a, b) => b.key.length - a.key.length);

  const tokens = text.split(/(\s+)/);
  const used = new Array(tokens.length).fill(false);
  const hits: Array<{
    tokenStart: number;
    tokenEnd: number;
    coreStart: number;
    coreEnd: number;
    target: PhraseGlossTarget;
  }> = [];

  const windows = contentTokenWindows(tokens).sort(
    (a, b) => b.cores.join(" ").length - a.cores.join(" ").length
  );

  for (const window of windows) {
    let blocked = false;
    for (let i = window.start; i <= window.end; i++) {
      if (used[i]) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const folded = normalizeFrenchSurface(window.cores.join(" "));
    const match = surfaceIndex.find((s) => s.key === folded);
    if (!match) continue;

    for (let i = window.start; i <= window.end; i++) used[i] = true;
    hits.push({
      tokenStart: window.start,
      tokenEnd: window.end,
      coreStart: window.displayStart,
      coreEnd: window.displayEnd,
      target: match.target,
    });
  }

  hits.sort((a, b) => a.tokenStart - b.tokenStart);

  const segments: PhraseGlossSegment[] = [];
  let cursor = 0;
  for (const hit of hits) {
    // Text before the hit window.
    if (cursor < hit.tokenStart) {
      segments.push({ kind: "text", text: tokens.slice(cursor, hit.tokenStart).join("") });
    }

    const firstToken = tokens[hit.tokenStart]!;
    const lastToken = tokens[hit.tokenEnd]!;

    if (hit.tokenStart === hit.tokenEnd) {
      const lead = firstToken.slice(0, hit.coreStart);
      const core = firstToken.slice(hit.coreStart, hit.coreEnd);
      const trail = firstToken.slice(hit.coreEnd);
      if (lead) segments.push({ kind: "text", text: lead });
      if (core) {
        segments.push({
          kind: "gloss",
          text: core,
          gloss: hit.target.gloss,
          targetId: hit.target.id,
          category: hit.target.category,
        });
      }
      if (trail) segments.push({ kind: "text", text: trail });
    } else {
      const lead = firstToken.slice(0, hit.coreStart);
      const firstCore = firstToken.slice(hit.coreStart);
      const middle = tokens.slice(hit.tokenStart + 1, hit.tokenEnd).join("");
      const lastCore = lastToken.slice(0, hit.coreEnd);
      const trail = lastToken.slice(hit.coreEnd);
      if (lead) segments.push({ kind: "text", text: lead });
      segments.push({
        kind: "gloss",
        text: `${firstCore}${middle}${lastCore}`,
        gloss: hit.target.gloss,
        targetId: hit.target.id,
        category: hit.target.category,
      });
      if (trail) segments.push({ kind: "text", text: trail });
    }
    cursor = hit.tokenEnd + 1;
  }

  if (cursor < tokens.length) {
    segments.push({ kind: "text", text: tokens.slice(cursor).join("") });
  }

  return mergeAdjacentTextSegments(segments);
}

function mergeAdjacentTextSegments(segments: PhraseGlossSegment[]): PhraseGlossSegment[] {
  const out: PhraseGlossSegment[] = [];
  for (const segment of segments) {
    if (!segment.text) continue;
    const prev = out[out.length - 1];
    if (segment.kind === "text" && prev?.kind === "text") {
      prev.text += segment.text;
    } else {
      out.push({ ...segment });
    }
  }
  return out.length > 0 ? out : [{ kind: "text", text: "" }];
}
