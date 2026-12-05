import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { APP_NAME } from "@/lib/brand";
import {
  INSTALL_APP_BLURB,
  INSTALL_APP_LABEL,
  isIosDevice,
  isStandaloneDisplay,
} from "@/lib/pwa-install";
import { PRACTICE_ACCENT_BAR_VISIBILITY_CLASS } from "@/lib/practice-ux";

const ROOT = path.resolve(process.cwd());
const ICONS_DIR = path.join(ROOT, "public/icons");
const SW_PATH = path.join(ROOT, "public/sw.js");
const LAYOUT_PATH = path.join(ROOT, "src/app/layout.tsx");
const REGISTER_PATH = path.join(ROOT, "src/components/ServiceWorkerRegister.tsx");
const WORKSPACE = path.join(ROOT, "src/components/DrillWorkspace.tsx");
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readPngSize(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("Chromium PWA installability", () => {
  const webManifest = manifest();

  it("exposes name, start_url, and standalone display", () => {
    expect(webManifest.name).toBe(APP_NAME);
    expect(webManifest.short_name).toBe(APP_NAME);
    expect(APP_NAME).toBe("Encore");
    expect(webManifest.start_url).toBe("/");
    expect(webManifest.scope).toBe("/");
    expect(webManifest.display).toBe("standalone");
    expect(webManifest.theme_color).toBe("#000000");
    expect(webManifest.background_color).toBe("#000000");
  });

  it("lists 192 and 512 PNG icons with purpose any, plus maskable", () => {
    const icons = webManifest.icons ?? [];
    const any192 = icons.find(
      (icon) => icon.sizes === "192x192" && icon.purpose === "any"
    );
    const any512 = icons.find(
      (icon) => icon.sizes === "512x512" && icon.purpose === "any"
    );
    const maskable = icons.filter((icon) => icon.purpose === "maskable");
    expect(any192?.src).toBe("/icons/icon-192.png");
    expect(any192?.type).toBe("image/png");
    expect(any512?.src).toBe("/icons/icon-512.png");
    expect(any512?.type).toBe("image/png");
    expect(maskable.map((icon) => icon.sizes).sort()).toEqual(["192x192", "512x512"]);
  });

  it("ships square PNG files at the declared sizes", () => {
    for (const [name, size] of [
      ["icon-192.png", 192],
      ["icon-512.png", 512],
      ["icon-192-maskable.png", 192],
      ["icon-512-maskable.png", 512],
    ] as const) {
      const { width, height } = readPngSize(path.join(ICONS_DIR, name));
      expect(width).toBe(size);
      expect(height).toBe(size);
    }
  });

  it("installs a fetch-handling service worker that claims the origin", () => {
    const sw = fs.readFileSync(SW_PATH, "utf8");
    expect(sw).toContain('addEventListener("install"');
    expect(sw).toContain("skipWaiting()");
    expect(sw).toContain('addEventListener("activate"');
    expect(sw).toContain("clients.claim()");
    expect(sw).toContain('addEventListener("fetch"');
    expect(sw).toContain("event.respondWith");
    expect(sw).not.toContain("caches.open");
  });

  it("copies public/ into the Fly runner image so /sw.js and icons ship", () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    expect(dockerfile).toContain("COPY --from=builder /app/public ./public");
  });

  it("registers the service worker from the root layout", () => {
    const layout = fs.readFileSync(LAYOUT_PATH, "utf8");
    const register = fs.readFileSync(REGISTER_PATH, "utf8");
    expect(layout).toContain("ServiceWorkerRegister");
    expect(register).toContain("serviceWorker");
    expect(register).toContain('register("/sw.js")');
  });

  it("treats standalone and iOS home-screen mode as already installed", () => {
    expect(isStandaloneDisplay(() => false, false)).toBe(false);
    expect(isStandaloneDisplay((query) => query === "(display-mode: standalone)", false)).toBe(
      true
    );
    expect(isStandaloneDisplay(() => false, true)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0")).toBe(false);
  });

  it("puts an install banner on sign-in that stays off in the installed app", () => {
    expect(INSTALL_APP_LABEL).toBe("Install the app");
    expect(INSTALL_APP_BLURB).toMatch(/home screen/i);
    const signin = fs.readFileSync(path.join(ROOT, "src/app/signin/page.tsx"), "utf8");
    const banner = fs.readFileSync(path.join(ROOT, "src/components/InstallAppBanner.tsx"), "utf8");
    expect(signin).toContain("InstallAppBanner");
    expect(signin).not.toMatch(/bg-(red|blue|yellow|green|purple)-500/);
    expect(banner).toContain("data-install-app-banner");
    expect(banner).toContain("data-install-app-button");
    expect(banner).toContain("INSTALL_APP_LABEL");
    expect(banner).toContain("isStandaloneDisplay");
    expect(banner).toContain("beforeinstallprompt");
    expect(banner).toContain("appinstalled");
    expect(banner).toContain("promptEvent.prompt");
    expect(banner).toContain("Add to Home Screen");
    expect(banner).toContain("if (isStandaloneDisplay()) return");
  });

  it("does not show the Practice accent bar on mobile", () => {
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain("hidden md:block");
    expect(PRACTICE_ACCENT_BAR_VISIBILITY_CLASS).toContain(
      "[@media(hover:none)_and_(pointer:coarse)]:hidden!"
    );
    const src = fs.readFileSync(WORKSPACE, "utf8");
    expect(src).toContain("PRACTICE_ACCENT_BAR_VISIBILITY_CLASS");
    expect(src).toContain("hidden md:block");
    expect(src).toContain("[@media(hover:none)_and_(pointer:coarse)]:hidden!");
  });
});
