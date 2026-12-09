import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  APP_DESCRIPTION,
  APP_DOCUMENT_TITLE,
  APP_NAME,
  APP_TAGLINE,
} from "@/lib/brand";

const NAV = path.resolve(process.cwd(), "src/components/NavShell.tsx");
const WORDMARK = path.resolve(process.cwd(), "src/components/AppWordmark.tsx");
const LAYOUT = path.resolve(process.cwd(), "src/app/layout.tsx");
const BRAND = path.resolve(process.cwd(), "src/lib/brand.ts");
const FONTS = path.resolve(process.cwd(), "src/lib/fonts.ts");
const GLOBALS = path.resolve(process.cwd(), "src/app/globals.css");
const SILKSCREEN = path.resolve(process.cwd(), "src/fonts/Silkscreen-Bold.ttf");

describe("Encore branding and hamburger nav", () => {
  it("uses Encore instead of engine-speak", () => {
    expect(APP_NAME).toBe("Encore");
    expect(APP_TAGLINE).toBe("Custom French conjugation, grammar, and syntax exercises");
    expect(APP_DESCRIPTION).not.toMatch(/engine|trainer|clitic/i);
    expect(APP_DOCUMENT_TITLE).toContain(APP_NAME);
    expect(APP_DOCUMENT_TITLE).toContain(APP_TAGLINE);
  });

  it("sets Encore in Silkscreen with no square mark", () => {
    const brand = fs.readFileSync(BRAND, "utf8");
    const nav = fs.readFileSync(NAV, "utf8");
    const wordmark = fs.readFileSync(WORDMARK, "utf8");
    const layout = fs.readFileSync(LAYOUT, "utf8");
    const fonts = fs.readFileSync(FONTS, "utf8");
    const css = fs.readFileSync(GLOBALS, "utf8");
    expect(fs.existsSync(SILKSCREEN)).toBe(true);
    expect(fonts).toContain("Silkscreen-Bold.ttf");
    expect(layout).toContain("silkscreen.variable");
    expect(css).toContain("--font-silkscreen");
    expect(wordmark).toContain("data-app-wordmark");
    expect(wordmark).toContain("font-wordmark");
    expect(wordmark).toContain("text-yellow-400");
    expect(wordmark).toContain("APP_NAME.slice(0, 2)");
    expect(wordmark).toContain("APP_NAME.slice(2)");
    expect(nav).toContain("AppWordmark");
    expect(nav).not.toContain("EncoreMark");
    expect(nav).not.toContain("data-encore-mark");
    expect(brand).not.toMatch(/APP_MARK/);
    expect(fs.existsSync(path.resolve(process.cwd(), "src/components/EncoreMark.tsx"))).toBe(
      false
    );
  });

  it("does not show an AI or Gemini status chip in the header", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    expect(nav).not.toContain("Sparkles");
    expect(nav).not.toContain("geminiConfigured");
    expect(nav).not.toContain("/api/config");
    expect(nav).not.toMatch(/["']AI["']/);
    expect(nav).not.toContain("Fallback");
    expect(nav).not.toContain("Demo");
  });

  it("puts Practice Log, Grammar, Guardrails, Lexicon, and Analytics behind a left hamburger", () => {
    const src = fs.readFileSync(NAV, "utf8");
    const toggleAt = src.indexOf("data-app-menu-toggle");
    const wordmarkAt = src.lastIndexOf("AppWordmark");
    expect(toggleAt).toBeGreaterThan(-1);
    expect(wordmarkAt).toBeGreaterThan(toggleAt);
    expect(src).toContain("data-app-menu");
    expect(src).toContain("Open menu");
    expect(src).toContain('href: "/practice-log"');
    expect(src).toContain('label: "Practice Log"');
    expect(src).toContain('href: "/config"');
    expect(src).toContain('label: "Grammar"');
    expect(src).toContain('href: "/guardrails"');
    expect(src).toContain('label: "Guardrails"');
    expect(src).toContain('href: "/lexicon"');
    expect(src).toContain('href: "/catalog"');
    expect(src).toContain('href: "/rerolls"');
    expect(src).toContain('href: "/vocabulary"');
    expect(src).toContain('href: "/levels"');
    expect(src).toContain('href: "/reports"');
    expect(src).toContain('href: "/bans"');
    expect(src).toContain("data-app-menu-admin");
    expect(src).toContain("data-app-menu-super-admin");
    expect(src).toContain("Super admin");
    expect(src).toContain('href: "/dashboard"');
    expect(src).toContain('href: "/"');
    expect(src).not.toContain('label: "Config"');
    expect(src).toContain("left-4 sm:left-6");
    expect(src).toContain("data-app-header-end");
    expect(src).not.toContain("right-4 sm:right-6");
    expect(src).not.toContain("grid-cols-4");
    expect(src).not.toContain("hidden md:flex");
    expect(src).toContain("APP_TAGLINE");
    expect(src).not.toContain("French Drill Engine");
  });

  it("hides the top bar on the sign-in and request-access pages", () => {
    const src = fs.readFileSync(NAV, "utf8");
    expect(src).toContain('pathname === "/signin"');
    expect(src).toContain('pathname === "/pending"');
    expect(src).toContain("hideChrome");
  });

  it("dims the page with an overlay outside the header so outside clicks close the menu", () => {
    const src = fs.readFileSync(NAV, "utf8");
    const overlayAt = src.indexOf("data-app-menu-overlay");
    const headerClose = src.indexOf("</header>");
    expect(overlayAt).toBeGreaterThan(headerClose);
    expect(src).toContain("fixed inset-0 z-40 bg-black/60");
    expect(src).toContain("onClick={() => setMenuOpen(false)}");
  });

  it("titles the document from brand constants", () => {
    const layout = fs.readFileSync(LAYOUT, "utf8");
    expect(layout).toContain("APP_NAME");
    expect(layout).toContain("APP_DOCUMENT_TITLE");
    expect(layout).not.toContain("French Drill Engine");
  });
});
