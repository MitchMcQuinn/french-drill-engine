/** Page A fades fully out. */
export const VIEW_FADE_OUT_MS = 280;

/** No deliberate empty pause — B starts as soon as A is gone. */
export const VIEW_HOLD_MS = 0;

/** Page B fades in after A reaches opacity 0 (no overlap). */
export const VIEW_FADE_IN_MS = 320;

/** Full sequential transition: out then in (no hold). */
export const VIEW_TRANSITION_MS = VIEW_FADE_OUT_MS + VIEW_HOLD_MS + VIEW_FADE_IN_MS;

/** @deprecated Alias of VIEW_TRANSITION_MS. */
export const VIEW_CROSSFADE_MS = VIEW_TRANSITION_MS;
