export function curriculumSectionTitle(): string {
  return "Curriculum";
}

export function curriculumSectionBlurb(): string {
  return "Practice always adapts to what you miss. Use a preset to choose how much of the grammar graph is in rotation.";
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
