import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ARROWS = path.resolve(ROOT, "src/components/LoadingArrows.tsx");
const NAV = path.resolve(ROOT, "src/components/NavShell.tsx");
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

  it("fades route changes in the app shell", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(nav).toContain("data-app-view={pathname}");
    expect(nav).toContain("app-view-transition");
    expect(css).toContain("@keyframes appViewIn");
    expect(css).toContain("@keyframes encoreSpin");
    expect(css).toContain(".encore-loading-arrows");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("replaces page loading copy with the spinner", () => {
    const dash = fs.readFileSync(DASH, "utf8");
    const grammar = fs.readFileSync(GRAMMAR, "utf8");
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    expect(dash).toContain("PageLoading");
    expect(dash).not.toContain("Loading analytics...");
    expect(grammar).toContain("PageLoading");
    expect(grammar).not.toContain("Loading grammar...");
    expect(workspace).toContain("PageLoading");
    expect(workspace).not.toContain("Generating your next exercise...");
    expect(workspace).not.toContain("animate-pulse");
  });
});
