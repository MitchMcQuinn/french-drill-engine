import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const nodes = sqliteTable("nodes", {
  nodeId: text("node_id").primaryKey(),
  category: text("category").notNull(),
  lemma: text("lemma").notNull(),
  metadataJson: text("metadata_json").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  staticWeight: real("static_weight").notNull().default(50),
  dynamicWeight: real("dynamic_weight").notNull().default(50),
  attempts: integer("attempts").notNull().default(0),
  errors: integer("errors").notNull().default(0),
  lastSeen: text("last_seen"),
  createdAt: text("created_at").notNull(),
});

export const engineConfig = sqliteTable("engine_config", {
  id: text("id").primaryKey(),
  mode: text("mode").notNull().default("dynamic"),
  dynamicFloorPct: real("dynamic_floor_pct").notNull().default(5),
  dynamicCeilingPct: real("dynamic_ceiling_pct").notNull().default(40),
  decayAlpha: real("decay_alpha").notNull().default(0.35),
  activePhase: integer("active_phase").notNull().default(3),
  updatedAt: text("updated_at").notNull(),
});

export const drillAttempts = sqliteTable("drill_attempts", {
  id: text("id").primaryKey(),
  viewerId: text("viewer_id").notNull().default(""),
  rollJson: text("roll_json").notNull(),
  promptJson: text("prompt_json").notNull(),
  userLine1: text("user_line1").notNull(),
  userLine2: text("user_line2").notNull(),
  isCorrect: integer("is_correct", { mode: "boolean" }).notNull(),
  canonicalCorrection: text("canonical_correction").notNull(),
  feedbackSummary: text("feedback_summary").notNull(),
  errorNodesJson: text("error_nodes_json").notNull(),
  masteredNodesJson: text("mastered_nodes_json").notNull(),
  modeUsed: text("mode_used").notNull(),
  createdAt: text("created_at").notNull(),
});

export const nodeWeightHistory = sqliteTable("node_weight_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nodeId: text("node_id").notNull(),
  dynamicWeight: real("dynamic_weight").notNull(),
  errorRate: real("error_rate").notNull(),
  eventType: text("event_type").notNull(), // "error" | "mastered" | "manual"
  createdAt: text("created_at").notNull(),
});
