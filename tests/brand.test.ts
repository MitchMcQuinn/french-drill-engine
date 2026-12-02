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
const MARK = path.resolve(process.cwd(), "src/components/EncoreMark.tsx");
const LAYOUT = path.resolve(process.cwd(), "src/app/layout.tsx");
const BRAND = path.resolve(process.cwd(), "src/lib/brand.ts");

describe("Encore branding and hamburger nav", () => {
  it("uses Encore instead of engine-speak", () => {
    expect(APP_NAME).toBe("Encore");
    expect(APP_TAGLINE).toMatch(/one sentence/i);
    expect(APP_DESCRIPTION).not.toMatch(/engine|trainer|clitic/i);
    expect(APP_DOCUMENT_TITLE).toContain(APP_NAME);
    expect(APP_DOCUMENT_TITLE).toContain(APP_TAGLINE);
  });

  it("uses a fleur-de-lis mark instead of EN letters", () => {
    const brand = fs.readFileSync(BRAND, "utf8");
    const mark = fs.readFileSync(MARK, "utf8");
    const nav = fs.readFileSync(NAV, "utf8");
    expect(brand).not.toMatch(/APP_MARK/);
    expect(mark).toContain("data-encore-mark");
    expect(mark).toContain("viewBox=\"0 0 100 100\"");
    expect(nav).toContain("EncoreMark");
    expect(nav).not.toMatch(/\bEN\b/);
    expect(nav).not.toContain("APP_MARK");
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

  it("puts Config, Lexicon, and Analytics behind the hamburger", () => {
    const src = fs.readFileSync(NAV, "utf8");
    expect(src).toContain("data-app-menu-toggle");
    expect(src).toContain("data-app-menu");
    expect(src).toContain("Open menu");
    expect(src).toContain('href: "/config"');
    expect(src).toContain('href: "/lexicon"');
    expect(src).toContain('href: "/dashboard"');
    expect(src).toContain('href: "/"');
    expect(src).not.toContain("grid-cols-4");
    expect(src).not.toContain("hidden md:flex");
    expect(src).toContain("APP_NAME");
    expect(src).not.toContain("French Drill Engine");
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
