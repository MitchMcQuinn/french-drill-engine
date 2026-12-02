/** Fade the leaving view out before the next view starts. */
export const VIEW_FADE_OUT_MS = 220;

/** Ease the entering view (and revealed content) in. */
export const VIEW_FADE_IN_MS = 360;

/** Old view finishes before the new view starts, so the two never overlap. */
export const VIEW_TRANSITION_MS = VIEW_FADE_OUT_MS + VIEW_FADE_IN_MS;
