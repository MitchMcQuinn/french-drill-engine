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

/** Give Next a moment to commit the navigated tree before VT snapshots B. */
export const VIEW_NAVIGATION_SAFETY_MS = 1500;

/** Dispatched at the start of a VT update callback (after A is snapshotted). */
export const VIEW_NAVIGATION_START_EVENT = "encore:navigation-start";

let viewTransitionLocked = false;

/** True while a route View Transition is capturing or animating. */
export function isViewTransitionLocked(): boolean {
  return viewTransitionLocked;
}

export function setViewTransitionLocked(locked: boolean): void {
  viewTransitionLocked = locked;
}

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

/** Two animation frames so layout/paint of the navigated page is committed. */
export function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve();
      return;
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}
