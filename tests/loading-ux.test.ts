import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  forceAppViewRepaint,
  LOADING_FADE_MS,
  LOADING_REVEAL_DELAY_MS,
} from "../src/lib/loading-ux";
import {
  VIEW_FADE_IN_MS,
  VIEW_FADE_OUT_MS,
  VIEW_HOLD_MS,
  VIEW_NAVIGATION_START_EVENT,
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
    expect(src).toContain("forceAppViewRepaint");
    expect(src).toContain("data-app-loading-wait");
    expect(src).toContain("data-app-loading-visible");
    expect(src).toContain("encore-loading-fade");
    expect(src).toContain("encore-loading-fade-in");
    expect(css).toContain(".encore-loading-fade");
    expect(css).toContain(".encore-loading-fade-in");
    expect(css).toContain("ease-in-out");
    expect(typeof forceAppViewRepaint).toBe("function");
  });

  it("repaints the app view after async content reveal without touching VT names", () => {
    const arrows = fs.readFileSync(ARROWS, "utf8");
    const stage = fs.readFileSync(STAGE, "utf8");
    const loading = fs.readFileSync(path.resolve(ROOT, "src/lib/loading-ux.ts"), "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(arrows).toContain("forceAppViewRepaint");
    expect(stage).toContain("forceAppViewRepaint");
    expect(loading).toContain("isViewTransitionLocked");
    expect(loading).not.toContain("setProperty(\"view-transition-name\"");
    expect(css).toContain("overflow: visible");
    expect(css).toContain("height: auto");
  });

  it("fades A out fully, holds empty, then fades B in with no overlap", () => {
    expect(VIEW_FADE_OUT_MS).toBe(280);
    expect(VIEW_HOLD_MS).toBe(120);
    expect(VIEW_FADE_IN_MS).toBe(320);
    expect(VIEW_TRANSITION_MS).toBe(720);
    const nav = fs.readFileSync(NAV, "utf8");
    const stage = fs.readFileSync(STAGE, "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    const arrows = fs.readFileSync(ARROWS, "utf8");
    expect(nav).toContain("ViewStage");
    expect(nav).toContain("useViewTransitionClicks");
    expect(nav).toContain("data-app-chrome");
    expect(nav).toContain("pathname={pathname}");
    expect(nav).toContain("VIEW_NAVIGATION_START_EVENT");
    expect(VIEW_NAVIGATION_START_EVENT).toBe("encore:navigation-start");
    expect(nav).not.toContain("onNavigate={() => setMenuOpen(false)}");
    expect(stage).toContain("data-app-view={pathname}");
    expect(stage).toContain("startViewTransition");
    expect(stage).toContain("useViewTransitionClicks");
    expect(stage).toContain("activeVtRef");
    expect(stage).toContain("useLayoutEffect");
    expect(stage).toContain("sequential");
    expect(stage).toContain("afterNextPaint");
    expect(stage).toContain("stopPropagation");
    expect(stage).toContain("setViewTransitionLocked");
    // Content reveal must not run a second opacity animation after VT.
    expect(arrows).not.toContain("app-content-fade");
    expect(arrows).toContain("data-app-content");
    expect(css).not.toContain("app-content-fade");
    expect(css).not.toContain("appViewCrossfadeOut");
    expect(css).not.toContain("appViewCrossfadeIn");
    expect(css).not.toContain("plus-lighter");
    expect(css).toContain("@keyframes appViewSequentialOut");
    expect(css).toContain("@keyframes appViewSequentialIn");
    expect(css).toContain("::view-transition-old(encore-view)");
    expect(css).toContain("::view-transition-new(encore-view)");
    expect(css).toContain("::view-transition-group(encore-view)");
    expect(css).toContain("appViewSequentialOut 720ms ease-in-out both");
    expect(css).toContain("appViewSequentialIn 720ms ease-in-out both");
    expect(css).toContain("animation-duration: 720ms");
    expect(css).toContain("38.9%");
    expect(css).toContain("55.6%");
    expect(css).toContain("background-color: #000000");
    expect(css).toContain("mix-blend-mode: normal");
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
    expect(workspace).toContain("RollTreeWaitAnimation");
    expect(workspace).toContain('data-practice-exercise-surface="skeleton"');
    expect(workspace).toContain("Generating your next exercise");
    expect(workspace).not.toContain("Generating your next exercise...");
    expect(workspace).not.toContain("animate-pulse");
  });
});
