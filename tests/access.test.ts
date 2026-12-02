import { describe, expect, it } from "vitest";
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  canAssignRole,
  canManageUser,
  isBootstrapSuperAdmin,
  menuHrefsForRole,
  normalizeEmail,
  roleAtLeast,
} from "@/lib/access";
import { encodeSignedPayload, mintGoogleSession, readGoogleSession } from "@/lib/google-session";
import { sharedDrillCatalogKey } from "@/lib/shared-catalog";
import type { RollResult } from "@/lib/types";

describe("access roles", () => {
  it("treats Mitch as the undeletable bootstrap super admin", () => {
    expect(isBootstrapSuperAdmin("MitchMcQuinn@gmail.com")).toBe(true);
    expect(normalizeEmail("  A@B.com ")).toBe("a@b.com");
    expect(canManageUser("super_admin", BOOTSTRAP_SUPER_ADMIN_EMAIL, "super_admin")).toBe(false);
    expect(canAssignRole("admin", "super_admin")).toBe(false);
    expect(canAssignRole("admin", "admin")).toBe(true);
    expect(canAssignRole("super_admin", "super_admin")).toBe(true);
    expect(roleAtLeast("admin", "user")).toBe(true);
    expect(roleAtLeast("user", "admin")).toBe(false);
  });

  it("hides grammar, lexicon, and guardrails from non super-admins", () => {
    expect(menuHrefsForRole("user")).toEqual(["/", "/practice-log", "/dashboard"]);
    expect(menuHrefsForRole("admin")).toContain("/admin");
    expect(menuHrefsForRole("admin")).not.toContain("/lexicon");
    expect(menuHrefsForRole("super_admin")).toEqual(
      expect.arrayContaining(["/admin", "/config", "/guardrails", "/lexicon"])
    );
  });
});

describe("google session cookies", () => {
  it("round-trips a signed session", () => {
    const previous = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "test-session-secret";
    try {
      const token = mintGoogleSession("Classmate@gmail.com", "Ada");
      const session = readGoogleSession(token);
      expect(session?.email).toBe("classmate@gmail.com");
      expect(session?.name).toBe("Ada");
      expect(readGoogleSession(token.slice(0, -2))).toBeNull();
      expect(encodeSignedPayload({ n: "abc" }).includes(".")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = previous;
    }
  });
});

describe("shared drill catalog key", () => {
  it("changes when a roll component changes", () => {
    const node = (id: string) =>
      ({
        node_id: id,
        category: "verb",
        lemma: id,
        metadata: { code: id },
        config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
        stats: { attempts: 0, errors: 0, last_seen: null },
      }) as RollResult["verb"];

    const roll = {
      roll_id: "r1",
      mode_used: "dynamic",
      clause_form: { ...node("clause_negative"), category: "clause_form", metadata: { code: "negative" } },
      tense_mood: { ...node("tense_passe_compose"), category: "tense_mood", metadata: { code: "passe_compose" } },
      syntactic_frame: {
        ...node("frame_labile_transitive"),
        category: "syntactic_frame",
        metadata: { code: "labile_transitive" },
      },
      verb: node("verb_descendre"),
      locked_auxiliary: "avoir",
      locked_preposition: null,
      complement_noun: { ...node("noun_poubelles"), category: "noun" },
      determiner_mode: "definite",
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: { ...node("subj_on"), category: "subject" },
      active_mechanics: [],
      stage_audits: [],
    } as RollResult;

    const key = sharedDrillCatalogKey(roll);
    expect(key).toContain("verb_descendre");
    expect(sharedDrillCatalogKey({ ...roll, determiner_mode: "indefinite" })).not.toBe(key);
  });
});
