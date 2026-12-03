/** Shared duration for the simultaneous old/new crossfade. */
export const VIEW_CROSSFADE_MS = 400;

/** @deprecated Prefer VIEW_CROSSFADE_MS — kept for call sites that still name in/out. */
export const VIEW_FADE_OUT_MS = VIEW_CROSSFADE_MS;

/** @deprecated Prefer VIEW_CROSSFADE_MS — kept for call sites that still name in/out. */
export const VIEW_FADE_IN_MS = VIEW_CROSSFADE_MS;

/** Old and new views animate together for this long. */
export const VIEW_TRANSITION_MS = VIEW_CROSSFADE_MS;
