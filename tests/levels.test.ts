import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyLevelEnabledOverlay,
  isLevelConfigCategory,
  levelLocksConfigMenus,
} from "@/lib/levels-ux";

const TEST_DB_PATH = path.resolve(process.cwd(), "data/test-levels.db");

describe("levels ux helpers", () => {
  it("locks config menus only when a level id is present", () => {
    expect(levelLocksConfigMenus(null)).toBe(false);
    expect(levelLocksConfigMenus("")).toBe(false);
    expect(levelLocksConfigMenus("level_abc")).toBe(true);
  });

  it("forces Grammar/Lexicon enables from the level map", () => {
    const nodes = [
      {
        node_id: "a",
        category: "tense_mood" as const,
        lemma: "A",
        metadata: {},
        config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
        stats: { attempts: 0, errors: 0, last_seen: null },
      },
      {
        node_id: "b",
        category: "verb" as const,
        lemma: "B",
        metadata: {},
        config: { enabled: true, static_weight: 50, dynamic_weight: 50 },
        stats: { attempts: 0, errors: 0, last_seen: null },
      },
    ];
    const map = new Map([
      ["a", true],
      ["b", false],
    ]);
    const overlaid = applyLevelEnabledOverlay(nodes, map);
    expect(overlaid[0]?.config.enabled).toBe(true);
    expect(overlaid[1]?.config.enabled).toBe(false);
  });
});

describe("levels repository", () => {
  beforeAll(() => {
    process.env.DATABASE_URL = TEST_DB_PATH;
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
  });

  afterAll(() => {
    const g = globalThis as {
      __frenchDrillSqlite?: { close?: () => void };
      __frenchDrillDb?: unknown;
      __frenchDrillBootstrapped?: boolean;
    };
    try {
      g.__frenchDrillSqlite?.close?.();
    } catch {
      /* ignore */
    }
    delete g.__frenchDrillSqlite;
    delete g.__frenchDrillDb;
    delete g.__frenchDrillBootstrapped;
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {
        /* ignore */
      }
    }
  });

  it("creates a named snapshot and applies it for an assigned classmate", async () => {
    const { getDb } = await import("@/db");
    getDb();
    const { getAllNodes, getAllNodesForViewer, getAppUserLevelId, listAppUsers, upsertAppUser } =
      await import("@/db/repository");
    const { createLevel, deleteLevel, getLevelById, listLevels, setLevelNodeEnabled } =
      await import("@/lib/repo/levels");

    for (const level of listLevels()) deleteLevel(level.id);

    const snapshot = getAllNodes()
      .filter((n) => isLevelConfigCategory(n.category))
      .map((n, index) => ({ node_id: n.node_id, enabled: index % 2 === 0 }));
    expect(snapshot.length).toBeGreaterThan(10);

    const level = createLevel({ name: "Class A", node_enabled: snapshot });
    expect(listLevels().map((l) => l.name)).toContain("Class A");
    expect(getLevelById(level.id)?.name).toBe("Class A");

    const firstOn = snapshot.find((n) => n.enabled)!;
    const firstOff = snapshot.find((n) => !n.enabled)!;
    setLevelNodeEnabled(level.id, firstOn.node_id, false);

    upsertAppUser({
      actorRole: "super_admin",
      email: "classmate@example.com",
      role: "user",
      levelId: level.id,
    });
    expect(getAppUserLevelId("classmate@example.com")).toBe(level.id);
    expect(listAppUsers().find((u) => u.email === "classmate@example.com")?.levelName).toBe(
      "Class A"
    );

    const applied = getAllNodesForViewer("viewer-classmate", undefined, { levelId: level.id });
    expect(applied.find((n) => n.node_id === firstOn.node_id)?.config.enabled).toBe(false);
    expect(applied.find((n) => n.node_id === firstOff.node_id)?.config.enabled).toBe(false);

    deleteLevel(level.id);
    expect(getAppUserLevelId("classmate@example.com")).toBeNull();
    expect(listLevels()).toHaveLength(0);
  });
});

describe("levels surface wiring", () => {
  it("registers Levels in nav and super-admin API gates", () => {
    const nav = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/NavShell.tsx"),
      "utf8"
    );
    expect(nav).toContain('href: "/levels"');
    expect(nav).toContain("levelLocked");
    const access = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/AdminAccessPanel.tsx"),
      "utf8"
    );
    expect(access).toContain("levelId");
    const api = fs.readFileSync(path.resolve(process.cwd(), "src/app/api/levels/route.ts"), "utf8");
    expect(api).toContain('requireRole(caller, "super_admin")');
  });
});
