import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { MECHANIC_CATALOG } from "@/lib/mechanics";
import {
  humanizeNodeId,
  PRACTICE_ERROR_LABELS,
  practiceErrorLabel,
} from "@/lib/error-labels";
import { SEED_NODES } from "@/db/seed-data";

const NAV = path.resolve(process.cwd(), "src/components/NavShell.tsx");
const DASHBOARD = path.resolve(process.cwd(), "src/components/BottleneckDashboard.tsx");
const LOG = path.resolve(process.cwd(), "src/components/PracticeLogPanel.tsx");
const PREVIEW = path.resolve(process.cwd(), "src/components/PracticeLogPreview.tsx");

describe("practice error labels", () => {
  it("covers every mechanic with a natural-language label and no underscores", () => {
    for (const id of Object.keys(MECHANIC_CATALOG)) {
      const label = PRACTICE_ERROR_LABELS[id];
      expect(label, id).toBeTruthy();
      expect(label).not.toMatch(/_/);
      expect(label.length).toBeGreaterThan(8);
      expect(practiceErrorLabel(id)).toBe(label);
    }
  });

  it("describes lexicon and grammar nodes from lemma instead of snake_case ids", () => {
    expect(
      practiceErrorLabel("noun_cartons", { lemma: "carton", category: "noun" })
    ).toBe("the word carton");
    expect(
      practiceErrorLabel("verb_sortir", { lemma: "sortir", category: "verb" })
    ).toBe("the verb sortir");
    expect(
      practiceErrorLabel("tense_futur_proche", {
        lemma: "Futur proche",
        category: "tense_mood",
      })
    ).toBe("the tense Futur proche");
    expect(humanizeNodeId("noun_cartons")).toBe("cartons");
    expect(humanizeNodeId("aux_eviction")).not.toMatch(/_/);
  });

  it("never returns an underscore for seed mechanic or tense nodes", () => {
    for (const node of SEED_NODES.filter((n) =>
      n.category === "mechanic" || n.category === "tense_mood"
    )) {
      expect(practiceErrorLabel(node.node_id, node)).not.toMatch(/_/);
    }
  });
});

describe("Practice Log page", () => {
  it("is its own hamburger item and is gone from Analytics", () => {
    const nav = fs.readFileSync(NAV, "utf8");
    const dashboard = fs.readFileSync(DASHBOARD, "utf8");
    const log = fs.readFileSync(LOG, "utf8");
    const preview = fs.readFileSync(PREVIEW, "utf8");
    expect(nav).toContain('href: "/practice-log"');
    expect(nav).toContain('label: "Practice Log"');
    expect(fs.existsSync(path.resolve(process.cwd(), "src/app/practice-log/page.tsx"))).toBe(
      true
    );
    expect(dashboard).not.toContain("Recent Practice Log");
    expect(dashboard).not.toContain("Penalized:");
    expect(dashboard).not.toContain("error_nodes");
    expect(preview).toContain("What went wrong:");
    expect(preview).toContain("{tag.label}");
    expect(log).toContain("practiceReplayHref");
    expect(log).toContain("practiceLogResponseTeaser");
    expect(log).toContain("RotateCcw");
    expect(log).toContain("data-redo-exercise");
    expect(log).toContain("data-preview-exercise");
    expect(log).toContain("Redo this exercise");
    expect(log).toContain("Flag");
    expect(log).toContain("data-report-exercise");
    expect(log).toContain("Report an issue with this drill");
    expect(log).toContain("/api/drill/report");
    expect(log).toContain("PracticeLogPreview");
    expect(preview).toContain("/api/drill/preview?attemptId=");
    expect(preview).toContain("data-preview-user-line1");
    expect(preview).toContain("createPortal");
    expect(preview).toContain("z-[80]");
    expect(preview).toContain("data-preview-conj-chip");
    expect(preview).toContain("preview?.line1_correct");
    expect(log).not.toContain("Penalized:");
    expect(log).not.toContain("error_nodes");
  });
});
