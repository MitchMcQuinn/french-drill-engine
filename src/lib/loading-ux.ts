/** Wait this long before showing the spinner so fast transitions stay clean. */
export const LOADING_REVEAL_DELAY_MS = 500;

/** Fade the spinner in and out. */
export const LOADING_FADE_MS = 220;

/**
 * View Transitions can leave async-mounted page content unpainted until the
 * next scroll/reflow (especially admin catalogs that load after navigation).
 * Nudge a no-op scroll and drop the VT name for one frame to force a paint.
 */
export function forceAppViewRepaint(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const view = document.querySelector<HTMLElement>("[data-app-view]");
  const x = window.scrollX;
  const y = window.scrollY;
  if (view) {
    view.style.setProperty("view-transition-name", "none");
  }
  window.scrollTo(x, y + 1);
  window.scrollTo(x, y);
  if (view) {
    void view.getBoundingClientRect();
    // Restore the named transition root on the next frame.
    window.requestAnimationFrame(() => {
      view.style.removeProperty("view-transition-name");
    });
  }
}
