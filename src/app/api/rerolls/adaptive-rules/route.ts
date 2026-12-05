import { z } from "zod";
import {
  clearActiveAdaptiveRollRules,
  disableAdaptiveRollRule,
  listAdaptiveRollRules,
} from "@/db/repository";
import { explainAdaptiveRule } from "@/lib/adaptive-constraints";
import {
  API_MAX_BODY_BYTES,
  API_RATE_LIMITS,
  jsonPrivate,
  readJsonBody,
  requireApiCaller,
  requireRole,
} from "@/lib/api-guard";

export const dynamic = "force-dynamic";

const PatchAdaptiveRulesSchema = z.object({
  rule_key: z.string().min(1).optional(),
  clear_active: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const caller = await requireApiCaller(
    request,
    "reroll-catalog-write",
    API_RATE_LIMITS.rerollCatalogWrite
  );
  if (caller instanceof Response) return caller;
  const forbidden = requireRole(caller, "admin");
  if (forbidden) return forbidden;

  try {
    const body = await readJsonBody(request, API_MAX_BODY_BYTES);
    if (!body.ok) return body.response;
    const parsed = PatchAdaptiveRulesSchema.safeParse(body.value);
    if (!parsed.success) {
      return jsonPrivate(
        { error: "Invalid adaptive rule update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.clear_active) {
      const cleared = clearActiveAdaptiveRollRules();
      const active = listAdaptiveRollRules({ activeOnly: true, limit: 50 }).map((rule) => ({
        ...rule,
        explanation: explainAdaptiveRule(rule),
      }));
      return jsonPrivate({ cleared, adaptive_rules: active });
    }

    if (!parsed.data.rule_key) {
      return jsonPrivate({ error: "rule_key is required" }, { status: 400 });
    }

    const updated = disableAdaptiveRollRule(parsed.data.rule_key);
    if (!updated) {
      return jsonPrivate({ error: "Adaptive rule not found" }, { status: 404 });
    }
    const active = listAdaptiveRollRules({ activeOnly: true, limit: 50 }).map((rule) => ({
      ...rule,
      explanation: explainAdaptiveRule(rule),
    }));
    return jsonPrivate({
      rule: { ...updated, explanation: explainAdaptiveRule(updated) },
      adaptive_rules: active,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update adaptive rules.";
    return jsonPrivate({ error: message }, { status: 500 });
  }
}
