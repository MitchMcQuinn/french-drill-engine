export const BOOTSTRAP_SUPER_ADMIN_EMAIL = "mitchmcquinn@gmail.com";

export const APP_ROLES = ["user", "admin", "super_admin"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAppRole(value: string): value is AppRole {
  return (APP_ROLES as readonly string[]).includes(value);
}

export function isBootstrapSuperAdmin(email: string): boolean {
  return normalizeEmail(email) === BOOTSTRAP_SUPER_ADMIN_EMAIL;
}

export function roleAtLeast(role: AppRole, minimum: AppRole): boolean {
  const rank: Record<AppRole, number> = { user: 0, admin: 1, super_admin: 2 };
  return rank[role] >= rank[minimum];
}

/** Admins can keep generating and checking answers past the learner daily caps. */
export function roleSkipsPracticeQuota(role: AppRole): boolean {
  return roleAtLeast(role, "admin");
}

export function canAssignRole(actor: AppRole, nextRole: AppRole): boolean {
  if (actor === "super_admin") return true;
  if (actor === "admin") return nextRole === "user" || nextRole === "admin";
  return false;
}

export function canManageUser(actor: AppRole, targetEmail: string, targetRole: AppRole): boolean {
  if (isBootstrapSuperAdmin(targetEmail)) return false;
  if (actor === "super_admin") return true;
  if (actor === "admin") return targetRole !== "super_admin";
  return false;
}

export function menuHrefsForRole(
  role: AppRole,
  options?: { levelLocked?: boolean }
): string[] {
  const items = ["/", "/practice-log", "/dashboard", "/config", "/guardrails", "/lexicon"];
  if (roleAtLeast(role, "admin")) items.push("/catalog", "/rerolls", "/admin");
  if (roleAtLeast(role, "super_admin")) {
    items.push("/vocabulary", "/bans", "/levels", "/reports");
  }
  if (options?.levelLocked) {
    return items.filter((href) => href !== "/config" && href !== "/lexicon");
  }
  return items;
}
