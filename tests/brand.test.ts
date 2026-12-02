import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  APP_DESCRIPTION,
  APP_DOCUMENT_TITLE,
  APP_MARK,
  APP_NAME,
  APP_TAGLINE,
} from "@/lib/brand";

const NAV = path.resolve(process.cwd(), "src/components/NavShell.tsx");
const LAYOUT = path.resolve(process.cwd(), "src/app/layout.tsx");

describe("Encore branding and hamburger nav", () => {
  it("uses Encore instead of engine-speak", () => {
    expect(APP_NAME).toBe("Encore");
    expect(APP_MARK).toBe("EN");
    expect(APP_TAGLINE).toMatch(/one sentence/i);
    expect(APP_DESCRIPTION).not.toMatch(/engine|trainer|clitic/i);
    expect(APP_DOCUMENT_TITLE).toContain(APP_NAME);
    expect(APP_DOCUMENT_TITLE).toContain(APP_TAGLINE);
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
    expect(src).toContain('onClick={() => setMenuOpen(false)}');
  });

  it("titles the document from brand constants", () => {
    const layout = fs.readFileSync(LAYOUT, "utf8");
    expect(layout).toContain("APP_NAME");
    expect(layout).toContain("APP_DOCUMENT_TITLE");
    expect(layout).not.toContain("French Drill Engine");
  });
});
