import fs from "fs";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";

const TEST_DB_PATH = path.resolve(process.cwd(), "data/test-integration.db");
process.env.DATABASE_URL = TEST_DB_PATH;

import {
  applyCreditAssignment,
  approveSharedDrill,
  consumeDailyGrade,
  consumeDailyUncachedGenerate,
  createNode,
  DAILY_GRADE_LIMIT,
  DAILY_UNCACHED_GENERATE_LIMIT,
  deleteNode,
  getAllNodes,
  getAnalyticsSummary,
  getAllNodesForViewer,
  getApprovedSharedDrill,
  listSharedCatalogItems,
  saveSharedDrillConjugationTable,
  getDrillAttemptForViewer,
  getDrillAttemptReportForViewer,
  getEngineConfig,
  getNodeById,
  recordDrillAttempt,
  resolveAppRole,
  reviewAccessRequest,
  submitAccessRequest,
  updateEngineConfig,
  updateViewerNodePrefs,
  upsertAppUser,
} from "@/db/repository";
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from "@/lib/access";
import { formatCanonicalSentences } from "@/lib/canonical-sentences";
import { buildPracticeLogPreview } from "@/lib/practice-log-preview";
import { SEED_NODES } from "@/db/seed-data";
import type { GradeOutput, PromptRenderOutput, RollResult } from "@/lib/types";

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
});

describe("SQLite + Drizzle Repository & Credit Assignment", () => {
  it("auto-seeds grammar, lexicon, and mechanic nodes on first access", () => {
    const allNodes = getAllNodes();
    expect(allNodes.length).toBeGreaterThan(90);

    const verbs = getAllNodes("verb");
    expect(verbs.length).toBeGreaterThanOrEqual(25);

    const futurProche = getNodeById("tense_futur_proche");
    expect(futurProche?.category).toBe("tense_mood");
    expect(futurProche?.lemma).toBe("Futur proche");
    expect(futurProche?.metadata.code).toBe("futur_proche");

    const present = getNodeById("tense_indicatif_present");
    expect(present?.category).toBe("tense_mood");
    expect(present?.lemma).toBe("Indicatif présent");
    expect(present?.metadata.code).toBe("indicatif_present");

    const config = getEngineConfig();
    expect(config.mode).toBe("dynamic");
    expect(config.active_phase).toBe(3);
    expect(config.dynamic_floor_pct).toBe(5);
    expect(config.dynamic_ceiling_pct).toBe(40);
  });

  it("applies targeted credit assignment only to error_nodes and mastered_nodes", () => {
    const beforeAux = getNodeById("aux_eviction")!;
    const beforeAgreement = getNodeById("direct_object_agreement")!;
    const beforeUnrelated = getNodeById("passive_agreement")!;

    const changes = applyCreditAssignment({
      errorNodes: ["aux_eviction"],
      masteredNodes: ["direct_object_agreement"],
      decayAlpha: 0.35,
    });

    expect(changes).toHaveLength(2);

    const afterAux = getNodeById("aux_eviction")!;
    const afterAgreement = getNodeById("direct_object_agreement")!;
    const afterUnrelated = getNodeById("passive_agreement")!;

    expect(afterAux.config.dynamic_weight).toBeGreaterThan(beforeAux.config.dynamic_weight);
    expect(afterAux.stats.errors).toBe(1);
    expect(afterAux.stats.attempts).toBe(1);

    expect(afterAgreement.config.dynamic_weight).toBeLessThan(
      beforeAgreement.config.dynamic_weight
    );
    expect(afterAgreement.stats.errors).toBe(0);
    expect(afterAgreement.stats.attempts).toBe(1);

    // Unrelated node must remain completely untouched
    expect(afterUnrelated.config.dynamic_weight).toBe(beforeUnrelated.config.dynamic_weight);
    expect(afterUnrelated.stats.attempts).toBe(0);
  });

  it("supports custom lexicon CRUD and dynamic config updates", () => {
    const created = createNode({
      category: "noun",
      lemma: "cuisinière",
      metadata: {
        gender: "F",
        number: "sg",
        elision: false,
        semantic_tags: ["#human", "#appliance"],
      },
    });
    expect(created.node_id).toBe("noun_cuisiniere");

    const updatedConfig = updateEngineConfig({ dynamic_floor_pct: 6 });
    expect(updatedConfig.mode).toBe("dynamic");
    expect(updatedConfig.dynamic_floor_pct).toBe(6);

    const summary = getAnalyticsSummary("test-viewer");
    expect(summary.mechanics.length).toBeGreaterThanOrEqual(10);
    expect(summary.ai_summary.headline.length).toBeGreaterThan(0);
    expect(summary.ai_summary.body.length).toBeGreaterThan(0);
    expect(Array.isArray(summary.progress.rolling_accuracy)).toBe(true);
    expect(Array.isArray(summary.progress.daily)).toBe(true);
    expect(Array.isArray(summary.progress.weight_trajectories)).toBe(true);

    expect(deleteNode(created.node_id)).toBe(true);
    expect(getNodeById(created.node_id)).toBeNull();
  });

  it("Analytics Canonical uses prompt sentences when the stored field is grader prose", () => {
    const seed = (id: string) => {
      const found = SEED_NODES.find((n) => n.node_id === id);
      if (!found) throw new Error(`Missing seed node ${id}`);
      return found;
    };
    const line1 = "Marie a sorti sa valise de la chambre.";
    const line2 = "Elle l'a sortie de la chambre.";
    const prompt: PromptRenderOutput = {
      target_verb_display: "sortir",
      line1_prompt: "Marie ______ sa valise de la chambre.",
      line2_instruction: "Pronominalisez.",
      context_hint: "",
      expected_line1_canonical: line1,
      expected_line2_canonical: line2,
    };
    const roll: RollResult = {
      roll_id: "test-analytics-canonical-row",
      mode_used: "dynamic",
      clause_form: seed("clause_declarative"),
      tense_mood: seed("tense_passe_compose"),
      syntactic_frame: seed("frame_labile_transitive"),
      verb: seed("verb_sortir"),
      locked_auxiliary: "avoir",
      locked_preposition: "de",
      complement_noun: seed("noun_valise"),
      determiner_mode: "definite",
      determiner_surface: "sa",
      complement_phrase: "sa valise de la chambre",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["la"],
      subject: seed("subj_marie"),
      active_mechanics: ["direct_object_agreement"],
      stage_audits: [],
    };
    const grade: GradeOutput = {
      is_correct: false,
      line1_correct: true,
      line2_correct: false,
      canonical_correction:
        "Line 2 should have past participle agreement with the preceding direct object clitic 'la' (f), resulting in 'Elle l'a sortie de la chambre.'",
      canonical_line1: line1,
      canonical_line2: line2,
      feedback_summary:
        "Line 2 should have past participle agreement with the preceding direct object clitic 'la' (f).",
      error_nodes: ["direct_object_agreement"],
      mastered_nodes: ["verb_sortir"],
    };

    recordDrillAttempt({
      viewerId: "test-viewer",
      roll,
      prompt,
      userLine1: line1,
      userLine2: "Elle l'a sorti de la chambre.",
      grade,
    });

    const row = getAnalyticsSummary("test-viewer").recent_attempts.find(
      (a) => a.user_line2 === "Elle l'a sorti de la chambre."
    );
    expect(row).toBeDefined();
    expect(row!.canonical_correction).toBe(formatCanonicalSentences(line1, line2));
    expect(row!.canonical_correction).not.toMatch(/should have/);
    expect(row!.error_tags).toEqual([
      {
        id: "direct_object_agreement",
        label: "Past participle didn't agree with the object",
      },
    ]);
    expect(row!.error_tags[0].label).not.toMatch(/_/);

    expect(
      getAnalyticsSummary("other-viewer").recent_attempts.find(
        (a) => a.user_line2 === "Elle l'a sorti de la chambre."
      )
    ).toBeUndefined();

    const after = getAnalyticsSummary("test-viewer");
    expect(after.progress.rolling_accuracy.length).toBeGreaterThan(0);
    expect(after.ai_summary.body).toMatch(/graded drill/);

    const replay = getDrillAttemptForViewer("test-viewer", row!.id);
    expect(replay?.roll.verb.lemma).toBe("sortir");
    expect(replay?.prompt.expected_line1_canonical).toBe(line1);
    expect(getDrillAttemptForViewer("other-viewer", row!.id)).toBeNull();

    const report = getDrillAttemptReportForViewer("test-viewer", row!.id);
    expect(report?.userLine2).toBe("Elle l'a sorti de la chambre.");
    expect(report?.prompt.expected_line1_canonical).toBe(line1);
    expect(report?.prompt.expected_line2_canonical).toBe(line2);
    expect(getDrillAttemptReportForViewer("other-viewer", row!.id)).toBeNull();

    const preview = buildPracticeLogPreview(report!);
    expect(preview.line1_prompt).toBe("Marie ______ sa valise de la chambre.");
    expect(preview.user_line1).toBe(line1);
    expect(preview.user_line2).toBe("Elle l'a sorti de la chambre.");
    expect(preview.canonical_line1).toBe(line1);
    expect(preview.canonical_line2).toBe(line2);
    expect(preview.line2_required).toBe(true);
    expect(preview.line1_correct).toBe(true);
    expect(preview.line2_correct).toBe(false);
    expect(preview.error_tags[0]?.label).not.toMatch(/_/);
    expect(preview.conjugation_table?.infinitive).toBe("sortir");
    expect(preview.feedback_summary.length).toBeGreaterThan(0);
  });

  it("keeps Mitch as bootstrap super admin and stores an approved shared drill", () => {
    expect(resolveAppRole(BOOTSTRAP_SUPER_ADMIN_EMAIL)).toBe("super_admin");
    upsertAppUser({
      actorRole: "super_admin",
      email: "classmate@example.com",
      role: "user",
    });
    expect(resolveAppRole("classmate@example.com")).toBe("user");

    const roll = {
      roll_id: "catalog-1",
      mode_used: "dynamic" as const,
      clause_form: getNodeById("clause_declarative")!,
      tense_mood: getNodeById("tense_passe_compose")!,
      syntactic_frame: getNodeById("frame_labile_transitive")!,
      verb: getNodeById("verb_descendre")!,
      locked_auxiliary: "avoir" as const,
      locked_preposition: null,
      complement_noun: getNodeById("noun_poubelles"),
      determiner_mode: "definite" as const,
      determiner_surface: "les",
      complement_phrase: "les poubelles",
      modifier_adverb: null,
      modifier_adjective: null,
      relative_or_demo_pronoun: null,
      target_clitics: ["les"],
      subject: getNodeById("subj_on")!,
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
    expect(getApprovedSharedDrill(roll)).toBeNull();
    saveSharedDrillConjugationTable(roll, {
      infinitive: "descendre",
      tense_mood_label: "Passé composé",
      tense_mood_code: "passe_compose",
      group: "3",
      group_label: "3rd group",
      irregular: true,
      irregular_note: "",
      notes: "",
      rows: [{ pronoun: "il", form: "a descendu", highlight: false }],
    });
    expect(listSharedCatalogItems().some((item) => item.verb === "descendre")).toBe(false);
    expect(getApprovedSharedDrill(roll)).toBeNull();

    approveSharedDrill({
      roll,
      prompt,
      approvedBy: "mitchmcquinn@gmail.com",
    });
    expect(getApprovedSharedDrill(roll)?.prompt?.expected_line1_canonical).toBe(
      "On a descendu les poubelles."
    );
    const listed = listSharedCatalogItems();
    expect(listed.every((item) => item.approved)).toBe(true);
    expect(listed.some((item) => item.verb === "descendre" && item.approved)).toBe(true);
    expect(listed.find((item) => item.verb === "descendre")?.expected_line1).toBe(
      "On a descendu les poubelles."
    );
  });

  it("caps uncached generates and grades per UTC day", () => {
    const viewer = "daily-limit-viewer";
    const day = new Date("2026-12-02T12:00:00.000Z");
    for (let i = 0; i < DAILY_UNCACHED_GENERATE_LIMIT; i += 1) {
      expect(consumeDailyUncachedGenerate(viewer, day)).toBe(true);
    }
    expect(consumeDailyUncachedGenerate(viewer, day)).toBe(false);
    for (let i = 0; i < DAILY_GRADE_LIMIT; i += 1) {
      expect(consumeDailyGrade(`${viewer}-g`, day)).toBe(true);
    }
    expect(consumeDailyGrade(`${viewer}-g`, day)).toBe(false);
  });

  it("lets a classmate request access and an admin approve them onto the allow list", () => {
    const email = "new-classmate@example.com";
    const request = submitAccessRequest({ email, name: "Ada" });
    expect(request.status).toBe("pending");
    expect(resolveAppRole(email)).toBeNull();

    const approved = reviewAccessRequest({
      actorRole: "admin",
      actorEmail: "admin@example.com",
      email,
      action: "approve",
    });
    expect(approved.status).toBe("approved");
    expect(resolveAppRole(email)).toBe("user");
  });

  it("keeps grammar toggles personal to each viewer", () => {
    const nodeId = "tense_indicatif_present";
    const ada = updateViewerNodePrefs("viewer-ada", nodeId, { enabled: false });
    expect(ada?.config.enabled).toBe(false);
    expect(getAllNodesForViewer("viewer-ada").find((n) => n.node_id === nodeId)?.config.enabled).toBe(
      false
    );
    expect(getAllNodesForViewer("viewer-bea").find((n) => n.node_id === nodeId)?.config.enabled).toBe(
      true
    );
    const summary = getAnalyticsSummary("viewer-ada");
    expect(
      summary.timeline.events.some((event) => event.node_id === nodeId && event.event_type === "disabled")
    ).toBe(true);
    expect(summary.timeline.nodes.find((n) => n.node_id === nodeId)?.enabled).toBe(false);
  });
});
