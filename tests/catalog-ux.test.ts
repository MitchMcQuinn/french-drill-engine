import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  applyCatalogKeyFallbacks,
  catalogFacets,
  catalogItemFromParts,
  catalogPageBlurb,
  EMPTY_CATALOG_FILTERS,
  filterCatalogItems,
  parseCatalogStatus,
  type CatalogListItem,
} from "@/lib/catalog-ux";
import type { NodeRecord, PromptRenderOutput, RollResult } from "@/lib/types";

const NAV = path.resolve(process.cwd(), "src/components/NavShell.tsx");

function node(id: string, category: NodeRecord["category"], lemma: string): NodeRecord {
  return {
    node_id: id,
    category,
    lemma,
    metadata: { code: id },
    config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
    stats: { attempts: 0, errors: 0, last_seen: null },
  };
}

function sampleItem(overrides: Partial<CatalogListItem> = {}): CatalogListItem {
  return {
    catalog_key: "key-1",
    approved: true,
    approved_by: "admin@example.com",
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-02T00:00:00.000Z",
    verb: "descendre",
    tense: "Passé composé",
    clause: "Déclarative",
    frame: "Transitive",
    subject: "on",
    complement: "poubelles",
    line1_prompt: "On ______ les poubelles.",
    line2_instruction: "Réécrivez.",
    expected_line1: "On a descendu les poubelles.",
    expected_line2: "On les a descendues.",
    ...overrides,
  };
}

describe("catalog filters", () => {
  it("maps a roll and prompt onto list fields", () => {
    const roll = {
      roll_id: "r1",
      mode_used: "dynamic",
      clause_form: node("clause_declarative", "clause_form", "Déclarative"),
      tense_mood: node("tense_passe_compose", "tense_mood", "Passé composé"),
      syntactic_frame: node("frame_labile_transitive", "syntactic_frame", "Labile transitive"),
      verb: node("verb_descendre", "verb", "descendre"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: node("noun_poubelles", "noun", "poubelles"),
      determiner_mode: "definite",
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: node("subj_on", "subject", "on"),
      active_mechanics: [],
      stage_audits: [],
    } as RollResult;
    const prompt: PromptRenderOutput = {
      target_verb_display: "descendre",
      line1_prompt: "On ______ les poubelles.",
      line2_instruction: "Réécrivez.",
      context_hint: "",
      expected_line1_canonical: "On a descendu les poubelles.",
      expected_line2_canonical: "On les a descendues.",
    };
    const item = catalogItemFromParts({
      catalog_key: "k",
      approved: true,
      approved_by: "a@b.com",
      created_at: "t0",
      updated_at: "t1",
      roll,
      prompt,
    });
    expect(item.verb).toBe("descendre");
    expect(item.tense).toBe("Passé composé");
    expect(item.clause).toBe("Déclarative");
    expect(item.expected_line2).toBe("On les a descendues.");
  });

  it("filters by status, verb, and prompt search", () => {
    const items = [
      sampleItem(),
      sampleItem({
        catalog_key: "key-2",
        approved: true,
        verb: "sortir",
        line1_prompt: "Marie ______ sa valise.",
        expected_line1: "Marie a sorti sa valise.",
      }),
    ];
    expect(filterCatalogItems(items, { ...EMPTY_CATALOG_FILTERS, status: "approved" })).toHaveLength(
      2
    );
    expect(filterCatalogItems(items, { ...EMPTY_CATALOG_FILTERS, verb: "descendre" })[0]?.verb).toBe(
      "descendre"
    );
    expect(filterCatalogItems(items, { ...EMPTY_CATALOG_FILTERS, q: "valise" })[0]?.verb).toBe(
      "sortir"
    );
    expect(filterCatalogItems(items, { ...EMPTY_CATALOG_FILTERS, q: "nobody" })).toEqual([]);
    expect(catalogFacets(items).verbs).toEqual(["descendre", "sortir"]);
    expect(parseCatalogStatus("pending")).toBe("all");
    expect(parseCatalogStatus("approved")).toBe("approved");
    expect(parseCatalogStatus("nope")).toBe("all");
    expect(catalogPageBlurb()).toMatch(/approved/i);
    const fromKey = applyCatalogKeyFallbacks(
      sampleItem({
        catalog_key: "negative|passe_compose|core_aux_etre|verb_passer|noun_escalier|subj_elle|definite",
        approved: true,
        verb: "",
        complement: "",
        subject: "",
        line1_prompt: "",
      }),
      (id) => ({ verb_passer: "passer", noun_escalier: "escalier", subj_elle: "elle" }[id] ?? "")
    );
    expect(fromKey.verb).toBe("passer");
    expect(fromKey.complement).toBe("escalier");
    expect(fromKey.subject).toBe("elle");
  });

  it("exposes Catalog as an admin-only hamburger item under Admin", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    expect(nav).toContain('href: "/catalog"');
    expect(nav).toContain('label: "Catalog"');
    expect(nav).toContain('minRole: "admin"');
    expect(nav).toContain('group: "admin"');
    expect(nav).toContain("data-app-menu-admin");
    expect(nav).toMatch(/data-app-menu-admin[\s\S]*Admin/);
    expect(nav.indexOf('href: "/catalog"')).toBeGreaterThan(nav.indexOf('group: "main"'));
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/catalog/page.tsx"))).toBe(true);
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/api/catalog/route.ts"))).toBe(true);
  });
});
