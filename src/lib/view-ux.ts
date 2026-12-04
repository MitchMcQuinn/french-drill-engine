/** Page A fades fully out. */
export const VIEW_FADE_OUT_MS = 280;

/** Brief empty beat after A is gone — nothing overlapping — before B fades in. */
export const VIEW_HOLD_MS = 120;

/** Page B fades in only after the hold (no crossfade). */
export const VIEW_FADE_IN_MS = 320;

/** Full sequential transition: out → hold → in. */
export const VIEW_TRANSITION_MS = VIEW_FADE_OUT_MS + VIEW_HOLD_MS + VIEW_FADE_IN_MS;

/** @deprecated Alias of VIEW_TRANSITION_MS. */
export const VIEW_CROSSFADE_MS = VIEW_TRANSITION_MS;

/** Keyframe % where A reaches opacity 0 (end of fade-out). */
export function viewFadeOutEndPct(
  outMs: number = VIEW_FADE_OUT_MS,
  totalMs: number = VIEW_TRANSITION_MS
): number {
  return Math.round((outMs / totalMs) * 1000) / 10;
}

/** Keyframe % where B may leave opacity 0 (end of hold). */
export function viewFadeInStartPct(
  outMs: number = VIEW_FADE_OUT_MS,
  holdMs: number = VIEW_HOLD_MS,
  totalMs: number = VIEW_TRANSITION_MS
): number {
  return Math.round(((outMs + holdMs) / totalMs) * 1000) / 10;
}
