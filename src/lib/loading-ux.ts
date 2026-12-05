import { isViewTransitionLocked } from "@/lib/view-ux";

/** Wait this long before showing the spinner so fast transitions stay clean. */
export const LOADING_REVEAL_DELAY_MS = 500;

/** Fade the spinner in and out. */
export const LOADING_FADE_MS = 220;

/**
 * View Transitions can leave async-mounted page content unpainted until the
 * next scroll/reflow (especially admin catalogs that load after navigation).
 * Nudge a no-op scroll to force paint. Never toggle view-transition-name —
 * that corrupts in-flight page transitions (fade out → same page fade in).
 */
export function forceAppViewRepaint(): void {
  if (typeof window === "undefined") return;
  if (isViewTransitionLocked()) return;
  const x = window.scrollX;
  const y = window.scrollY;
  window.scrollTo(x, y + 1);
  window.scrollTo(x, y);
}
