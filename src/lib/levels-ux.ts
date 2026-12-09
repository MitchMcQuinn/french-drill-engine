import {
  CONFIG_NODE_CATEGORIES,
  LEXICON_NODE_CATEGORIES,
} from "@/lib/config-ux";
import type { NodeCategory, NodeRecord } from "@/lib/types";

/** Grammar + Lexicon categories a Level may preset. */
export const LEVEL_CONFIG_CATEGORIES: readonly NodeCategory[] = [
  ...CONFIG_NODE_CATEGORIES,
  ...LEXICON_NODE_CATEGORIES,
];

export function isLevelConfigCategory(category: string): boolean {
  return (LEVEL_CONFIG_CATEGORIES as readonly string[]).includes(category);
}

/** Menu routes locked when a classmate is assigned a Level. */
export const LEVEL_LOCKED_MENU_HREFS = ["/config", "/lexicon"] as const;

export function isLevelLockedMenuHref(href: string): boolean {
  return (LEVEL_LOCKED_MENU_HREFS as readonly string[]).includes(href);
}

export function levelLocksConfigMenus(levelId: string | null | undefined): boolean {
  return Boolean(levelId && levelId.trim());
}

export type LevelNodeEnabledMap = Map<string, boolean>;

/** Apply a Level's enabled map onto Grammar/Lexicon nodes; other categories unchanged. */
export function applyLevelEnabledOverlay(
  nodes: NodeRecord[],
  enabledByNodeId: LevelNodeEnabledMap | null | undefined
): NodeRecord[] {
  if (!enabledByNodeId || enabledByNodeId.size === 0) return nodes;
  return nodes.map((node) => {
    if (!isLevelConfigCategory(node.category)) return node;
    const enabled = enabledByNodeId.has(node.node_id)
      ? Boolean(enabledByNodeId.get(node.node_id))
      : false;
    if (node.config.enabled === enabled) return node;
    return {
      ...node,
      config: { ...node.config, enabled },
    };
  });
}

export function countEnabledLevelNodes(
  nodes: Array<{ enabled: boolean }>
): { total: number; enabled: number } {
  const total = nodes.length;
  const enabled = nodes.filter((n) => n.enabled).length;
  return { total, enabled };
}
