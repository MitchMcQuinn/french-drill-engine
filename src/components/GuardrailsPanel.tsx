"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import type { EngineConfigRecord } from "@/lib/types";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  adaptationLevelFromAlpha,
  adaptationRateIncreaseHint,
  adaptationSliderTitle,
  alphaFromAdaptationLevel,
  ceilingCapIncreaseHint,
  ceilingLevelFromPct,
  ceilingSliderTitle,
  clampCeilingPct,
  floorBaselineIncreaseHint,
  floorLevelFromPct,
  floorSliderTitle,
  GUARDRAIL_LEVELS,
  guardrailLevelLabel,
  guardrailsGrammarHandoff,
  guardrailsPageBlurb,
  guardrailsRangeBlurb,
  pctFromCeilingLevel,
  pctFromFloorLevel,
  type GuardrailLevel,
} from "@/lib/config-ux";

function LevelPicker({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: GuardrailLevel;
  disabled: boolean;
  onChange: (level: GuardrailLevel) => void;
}) {
  return (
    <div
      data-config-guardrail-levels={name}
      className="grid grid-cols-3 rounded-md border border-zinc-800 overflow-hidden"
    >
      {GUARDRAIL_LEVELS.map((level) => {
        const selected = value === level;
        return (
          <button
            key={level}
            type="button"
            disabled={disabled}
            data-config-guardrail-level={`${name}-${level}`}
            onClick={() => onChange(level)}
            className={`px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
              selected
                ? "bg-white text-black"
                : "bg-black text-zinc-400 hover:text-white hover:bg-zinc-900"
            }`}
          >
            {guardrailLevelLabel(level)}
          </button>
        );
      })}
    </div>
  );
}

export function GuardrailsPanel() {
  const [config, setConfig] = useState<EngineConfigRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const cfgRes = await fetch("/api/config");
      const cfgData = await cfgRes.json();
      setConfig(cfgData.config);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2500);
  };

  const patchConfig = async (patch: Record<string, unknown>, message: string) => {
    setSavingConfig(true);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.config) {
        setConfig(data.config);
        flashStatus(message);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const saveLevels = (
    next: Pick<EngineConfigRecord, "dynamic_floor_pct" | "dynamic_ceiling_pct" | "decay_alpha">
  ) => {
    setConfig((prev) => (prev ? { ...prev, ...next } : prev));
    void patchConfig(next, "Guardrails saved");
  };

  if (loading || !config) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading guardrails...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
            Adaptive Guardrails
          </h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            {guardrailsPageBlurb()} {guardrailsGrammarHandoff()}{" "}
            <Link
              href="/config"
              data-guardrails-grammar-handoff
              className="text-zinc-200 underline underline-offset-2 hover:text-white"
            >
              Open Grammar
            </Link>
          </p>
        </div>

        {statusMsg && (
          <span className="px-3 py-1.5 rounded-md bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 text-xs font-mono">
            {statusMsg}
          </span>
        )}
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
          <span>How practice adapts</span>
          <InfoTooltip text="How much of each session goes to known vs weak topics, and how quickly that mix moves after each answer." />
        </h2>

        <div className="grid gap-5 md:grid-cols-3 text-xs">
          <div>
            <div className="font-medium text-zinc-300 mb-2">
              <span className="inline-flex items-center gap-1">
                {floorSliderTitle()}
                <InfoTooltip text="How often topics you already know still come back, so they stay in rotation." />
              </span>
            </div>
            <LevelPicker
              name="floor"
              value={floorLevelFromPct(config.dynamic_floor_pct)}
              disabled={savingConfig}
              onChange={(level) => {
                const floor = pctFromFloorLevel(level);
                saveLevels({
                  dynamic_floor_pct: floor,
                  dynamic_ceiling_pct: clampCeilingPct(config.dynamic_ceiling_pct, floor),
                  decay_alpha: config.decay_alpha,
                });
              }}
            />
            <p
              data-config-guardrail-hint="floor"
              className="mt-2 text-[11px] leading-relaxed text-zinc-500"
            >
              {floorBaselineIncreaseHint()}
            </p>
          </div>

          <div>
            <div className="font-medium text-zinc-300 mb-2">
              <span className="inline-flex items-center gap-1">
                {ceilingSliderTitle()}
                <InfoTooltip text="How much of a session one weak topic can take, so a miss does not take over practice." />
              </span>
            </div>
            <LevelPicker
              name="ceiling"
              value={ceilingLevelFromPct(config.dynamic_ceiling_pct)}
              disabled={savingConfig}
              onChange={(level) => {
                saveLevels({
                  dynamic_floor_pct: config.dynamic_floor_pct,
                  dynamic_ceiling_pct: pctFromCeilingLevel(level),
                  decay_alpha: config.decay_alpha,
                });
              }}
            />
            <p
              data-config-guardrail-hint="ceiling"
              className="mt-2 text-[11px] leading-relaxed text-zinc-500"
            >
              {ceilingCapIncreaseHint()}
            </p>
          </div>

          <div>
            <div className="font-medium text-zinc-300 mb-2">
              <span className="inline-flex items-center gap-1">
                {adaptationSliderTitle()}
                <InfoTooltip text="How quickly the mix of exercises shifts after a right or wrong answer. Low holds the mix; High reacts right away." />
              </span>
            </div>
            <LevelPicker
              name="adaptation"
              value={adaptationLevelFromAlpha(config.decay_alpha)}
              disabled={savingConfig}
              onChange={(level) => {
                saveLevels({
                  dynamic_floor_pct: config.dynamic_floor_pct,
                  dynamic_ceiling_pct: config.dynamic_ceiling_pct,
                  decay_alpha: alphaFromAdaptationLevel(level),
                });
              }}
            />
            <p
              data-config-guardrail-hint="adaptation"
              className="mt-2 text-[11px] leading-relaxed text-zinc-500"
            >
              {adaptationRateIncreaseHint()}
            </p>
          </div>
        </div>
        <p data-config-guardrail-range-blurb className="text-[11px] leading-relaxed text-zinc-500">
          {guardrailsRangeBlurb()}
        </p>
      </div>
    </div>
  );
}
