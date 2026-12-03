import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { LOADING_FADE_MS, LOADING_REVEAL_DELAY_MS } from "../src/lib/loading-ux";
import {
  VIEW_CROSSFADE_MS,
  VIEW_FADE_IN_MS,
  VIEW_FADE_OUT_MS,
  VIEW_TRANSITION_MS,
} from "../src/lib/view-ux";

const ROOT = process.cwd();
const ARROWS = path.resolve(ROOT, "src/components/LoadingArrows.tsx");
const NAV = path.resolve(ROOT, "src/components/NavShell.tsx");
const STAGE = path.resolve(ROOT, "src/components/ViewStage.tsx");
const GLOBALS = path.resolve(ROOT, "src/app/globals.css");
const DASH = path.resolve(ROOT, "src/components/BottleneckDashboard.tsx");
const GRAMMAR = path.resolve(ROOT, "src/components/ConfigPanel.tsx");
const WORKSPACE = path.resolve(ROOT, "src/components/DrillWorkspace.tsx");

describe("view transitions and loading arrows", () => {
  it("spins a yellow-and-white pair of circular arrows", () => {
    const src = fs.readFileSync(ARROWS, "utf8");
    expect(src).toContain("data-app-loading-arrows");
    expect(src).toContain("#facc15");
    expect(src).toContain("#ffffff");
    expect(src).toContain('role="status"');
    expect(src).toContain("sr-only");
    expect(src).toContain("data-app-loading");
  });

  it("waits half a second before revealing the spinner and fades it in and out", () => {
    expect(LOADING_REVEAL_DELAY_MS).toBe(500);
    expect(LOADING_FADE_MS).toBe(220);
    const src = fs.readFileSync(ARROWS, "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(src).toContain("LOADING_REVEAL_DELAY_MS");
    expect(src).toContain("LOADING_FADE_MS");
    expect(src).toContain("data-app-loading-wait");
    expect(src).toContain("data-app-loading-visible");
    expect(src).toContain("encore-loading-fade");
    expect(src).toContain("encore-loading-fade-in");
    expect(css).toContain(".encore-loading-fade");
    expect(css).toContain(".encore-loading-fade-in");
    expect(css).toContain("ease-in-out");
  });

  it("crossfades views simultaneously and does not double-fade content", () => {
    expect(VIEW_CROSSFADE_MS).toBe(400);
    expect(VIEW_FADE_OUT_MS).toBe(400);
    expect(VIEW_FADE_IN_MS).toBe(400);
    expect(VIEW_TRANSITION_MS).toBe(400);
    const nav = fs.readFileSync(NAV, "utf8");
    const stage = fs.readFileSync(STAGE, "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    const arrows = fs.readFileSync(ARROWS, "utf8");
    expect(nav).toContain("ViewStage");
    expect(nav).toContain("useViewTransitionClicks");
    expect(nav).toContain("data-app-chrome");
    expect(nav).toContain("pathname={pathname}");
    expect(stage).toContain("data-app-view={pathname}");
    expect(stage).toContain("startViewTransition");
    expect(stage).toContain("useViewTransitionClicks");
    expect(stage).toContain("activeVtRef");
    expect(stage).toContain("useLayoutEffect");
    // Content reveal must not run a second opacity animation after VT.
    expect(arrows).not.toContain("app-content-fade");
    expect(arrows).toContain("data-app-content");
    expect(css).not.toContain("app-content-fade");
    expect(css).not.toContain("appViewInAfterOut");
    expect(css).toContain("@keyframes appViewCrossfadeOut");
    expect(css).toContain("@keyframes appViewCrossfadeIn");
    expect(css).toContain("::view-transition-old(encore-view)");
    expect(css).toContain("::view-transition-new(encore-view)");
    expect(css).toContain("::view-transition-group(encore-view)");
    expect(css).toContain("appViewCrossfadeOut 400ms ease-in-out both");
    expect(css).toContain("appViewCrossfadeIn 400ms ease-in-out both");
    expect(css).toContain("animation-duration: 400ms");
    expect(css).toContain("mix-blend-mode: plus-lighter");
    expect(css).toContain("@keyframes encoreSpin");
    expect(css).toContain(".encore-loading-arrows");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("replaces page loading copy with the spinner", () => {
    const dash = fs.readFileSync(DASH, "utf8");
    const grammar = fs.readFileSync(GRAMMAR, "utf8");
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(dash).toContain("PageLoading");
    expect(dash).toContain("loading={loading || !timeline}");
    expect(dash).not.toContain("Loading analytics...");
    expect(grammar).toContain("PageLoading");
    expect(grammar).not.toContain("Loading grammar...");
    expect(workspace).toContain("PageLoading");
    expect(workspace).toContain('loading={exerciseSurface === "skeleton"}');
    expect(workspace).not.toContain("Generating your next exercise...");
    expect(workspace).not.toContain("animate-pulse");
  });
});
