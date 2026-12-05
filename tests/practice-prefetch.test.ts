import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import {
  practiceGenerateCacheKey,
  readPracticeGenerateContext,
  shouldPrefetchNextPracticeDrill,
} from "@/lib/practice-generate";

const ROOT = process.cwd();
const WORKSPACE = path.resolve(ROOT, "src/components/DrillWorkspace.tsx");
const GENERATE = path.resolve(ROOT, "src/lib/practice-generate.ts");

describe("practice next-drill prefetch", () => {
  it("exposes cache keys and skips prefetch for replay links", () => {
    expect(shouldPrefetchNextPracticeDrill(null)).toBe(true);
    expect(shouldPrefetchNextPracticeDrill("attempt-1")).toBe(false);
    const a = practiceGenerateCacheKey({}, null);
    const b = practiceGenerateCacheKey({ forceVerbNodeId: "verb_avoir" }, null);
    expect(a).not.toBe(b);
    expect(readPracticeGenerateContext("?forceVerbNodeId=verb_avoir").forceBody).toEqual({
      forceVerbNodeId: "verb_avoir",
    });
  });

  it("wires background prefetch into DrillWorkspace Next / restore paths", () => {
    const workspace = fs.readFileSync(WORKSPACE, "utf8");
    const helper = fs.readFileSync(GENERATE, "utf8");
    expect(helper).toContain("requestPracticeDrill");
    expect(helper).toContain("preparePracticeDrill");
    expect(helper).toContain("shouldPrefetchNextPracticeDrill");
    expect(workspace).toContain("prefetchedRef");
    expect(workspace).toContain("beginPrefetchNext");
    expect(workspace).toContain("requestPracticeDrill");
    expect(workspace).toContain("beginPrefetchNext()");
    // Next uses a ready prefetch without forcing the wait spinner first.
    const loadFn = workspace.slice(
      workspace.indexOf("const loadNextExercise"),
      workspace.indexOf("useEffect(() => {", workspace.indexOf("const loadNextExercise") + 1)
    );
    expect(loadFn).toContain("setLoadingExercise(true)");
    expect(loadFn.indexOf("cached")).toBeGreaterThan(-1);
    expect(loadFn).toContain("if (cached)");
    expect(loadFn).toContain("beginPrefetchNext()");
  });

  it("requestPracticeDrill posts generate and prepares the payload", async () => {
    const { requestPracticeDrill } = await import("@/lib/practice-generate");
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        roll: {
          roll_id: "r1",
          clause_form: { node_id: "clause_declarative", lemma: "Déclarative", metadata: { code: "declarative" }, category: "clause_form", config: { enabled: true, static_weight: 1, dynamic_weight: 1 }, stats: { attempts: 0, errors: 0, last_seen: null } },
          tense_mood: { node_id: "tense_indicatif_present", lemma: "Indicatif présent", metadata: { code: "indicatif_present" }, category: "tense_mood", config: { enabled: true, static_weight: 1, dynamic_weight: 1 }, stats: { attempts: 0, errors: 0, last_seen: null } },
          syntactic_frame: { node_id: "frame_core_avoir", lemma: "Core Auxiliary Avoir", metadata: { code: "core_avoir" }, category: "syntactic_frame", config: { enabled: true, static_weight: 1, dynamic_weight: 1 }, stats: { attempts: 0, errors: 0, last_seen: null } },
          verb: { node_id: "verb_avoir", lemma: "avoir", metadata: { valency: ["transitive_direct"], prepositions: [] }, category: "verb", config: { enabled: true, static_weight: 1, dynamic_weight: 1 }, stats: { attempts: 0, errors: 0, last_seen: null } },
          subject: { node_id: "subj_marie", lemma: "Marie", metadata: { gender: "F", number: "sg", person: 3, pronoun: "elle" }, category: "subject", config: { enabled: true, static_weight: 1, dynamic_weight: 1 }, stats: { attempts: 0, errors: 0, last_seen: null } },
          complement_noun: null,
          complement_phrase: null,
          locked_auxiliary: "avoir",
          locked_preposition: null,
          determiner_mode: "none",
          target_clitics: [],
          active_mechanics: [],
          stage_audits: [],
        },
        prompt: {
          target_verb_display: "avoir",
          line1_prompt: "Marie ______ une clé.",
          line2_instruction: "",
          context_hint: "",
          expected_line1_canonical: "Marie a une clé.",
          expected_line2_canonical: "",
        },
        llm_provider: "fallback",
      }),
    }));
    const drill = await requestPracticeDrill({
      forceBody: {},
      replayId: null,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(drill.prompt.expected_line1_canonical).toContain("clé");
  });
});
