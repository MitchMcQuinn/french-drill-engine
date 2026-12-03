/** Page A fades fully out. */
export const VIEW_FADE_OUT_MS = 280;

/** Brief empty beat between A and B (no overlapping content). */
export const VIEW_HOLD_MS = 100;

/** Page B fades in after the hold. */
export const VIEW_FADE_IN_MS = 320;

/** Full sequential transition: out + hold + in. */
export const VIEW_TRANSITION_MS = VIEW_FADE_OUT_MS + VIEW_HOLD_MS + VIEW_FADE_IN_MS;

/** @deprecated Sequential no longer crossfades; alias of VIEW_TRANSITION_MS. */
export const VIEW_CROSSFADE_MS = VIEW_TRANSITION_MS;
