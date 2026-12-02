export function configPageBlurb(): string {
  return "The full grammar graph is in rotation. Practice adapts to what you miss. Turn items on or off below.";
}

/** Layman captions under Adaptive Guardrail sliders on Config. */

export function floorBaselineIncreaseHint(): string {
  return "Increase this value if you want to keep seeing topics you already know, so they do not drop out of practice.";
}

export function ceilingCapIncreaseHint(): string {
  return "Increase this value if you want to spend more of each session on the topics you keep missing.";
}

export function adaptationRateIncreaseHint(): string {
  return "Increase this value if you want to have the mix of exercises shift faster after each right or wrong answer.";
}
