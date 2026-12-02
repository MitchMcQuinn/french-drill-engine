"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { DynamicWeightTimeline } from "@/components/DynamicWeightTimeline";
import type { AnalyticsTimeline } from "@/lib/analytics-timeline";

export function BottleneckDashboard() {
  const [timeline, setTimeline] = useState<AnalyticsTimeline | null>(null);
  const [longestStreak, setLongestStreak] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then((payload: { timeline?: AnalyticsTimeline; streaks?: { longest?: number } }) => {
        setTimeline(payload.timeline ?? { nodes: [], events: [] });
        setLongestStreak(
          typeof payload.streaks?.longest === "number" && Number.isFinite(payload.streaks.longest)
            ? Math.max(0, Math.floor(payload.streaks.longest))
            : 0
        );
      })
      .catch(() => {
        setTimeline({ nodes: [], events: [] });
        setLongestStreak(0);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !timeline) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-400 gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-white" />
        <span>Loading analytics...</span>
      </div>
    );
  }

  return <DynamicWeightTimeline timeline={timeline} longestStreak={longestStreak} />;
}
