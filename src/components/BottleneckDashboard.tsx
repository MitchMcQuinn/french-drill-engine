"use client";

import React, { useEffect, useState } from "react";
import { DynamicWeightTimeline } from "@/components/DynamicWeightTimeline";
import { PageLoading } from "@/components/LoadingArrows";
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
    return <PageLoading label="Loading analytics" />;
  }

  return (
    <div className="app-content-fade">
      <DynamicWeightTimeline timeline={timeline} longestStreak={longestStreak} />
    </div>
  );
}
