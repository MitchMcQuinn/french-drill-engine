"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import {
  forceAppViewRepaint,
  LOADING_FADE_MS,
  LOADING_REVEAL_DELAY_MS,
} from "@/lib/loading-ux";

function useDelayedSpinner(loading: boolean): { mounted: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (loading) {
      setMounted(false);
      setVisible(false);
      const show = window.setTimeout(() => setMounted(true), LOADING_REVEAL_DELAY_MS);
      return () => window.clearTimeout(show);
    }
    setVisible(false);
    const hide = window.setTimeout(() => setMounted(false), LOADING_FADE_MS);
    return () => window.clearTimeout(hide);
  }, [loading]);

  useEffect(() => {
    if (!mounted || !loading) return;
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setVisible(true));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [mounted, loading]);

  return { mounted, visible };
}

/** Two chasing circular arrows: ENCORE yellow on top, white below. */
export function LoadingArrows({ className = "" }: { className?: string }) {
  return (
    <svg
      data-app-loading-arrows
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`encore-loading-arrows ${className}`.trim()}
    >
      <path
        d="M 15.1 25.8 A 18 18 0 0 1 48.4 24.7"
        stroke="#facc15"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 52.6 20.9 L 49.7 28.8 L 43.8 22.7"
        stroke="#facc15"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 48.9 38.2 A 18 18 0 0 1 15.6 39.3"
        stroke="#ffffff"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 11.4 43.1 L 14.3 35.2 L 20.2 41.3"
        stroke="#ffffff"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PageLoading({
  label,
  loading = true,
  children,
  className = "min-h-[calc(100vh-8rem)]",
  size = "lg",
}: {
  label: string;
  loading?: boolean;
  children?: ReactNode;
  className?: string;
  size?: "sm" | "lg";
}) {
  const { mounted, visible } = useDelayedSpinner(loading);

  useLayoutEffect(() => {
    if (loading) return;
    // Content often mounts after the route View Transition snapshot. Without a
    // paint kick, Chromium can leave the page blank until the user scrolls.
    forceAppViewRepaint();
  }, [loading]);

  return (
    <div className="relative" aria-busy={loading || undefined}>
      {/*
        Route transitions are owned by the View Transition API on [data-app-view]
        (A fully out, then B in — no overlap). Do not remount children with a
        second opacity animation mid-swap — that reintroduces the flash.
        Reveal content at full opacity; only the delayed spinner fades.
      */}
      {loading ? (
        <div
          className={className}
          aria-hidden={mounted ? true : undefined}
          data-app-loading-wait={mounted ? undefined : "true"}
        />
      ) : (
        <div data-app-content>{children}</div>
      )}
      {mounted ? (
        <div
          data-app-loading
          data-app-loading-visible={visible ? "true" : "false"}
          role="status"
          aria-label={label}
          className={`encore-loading-fade absolute inset-0 flex items-center justify-center ${
            loading ? "" : "pointer-events-none"
          } ${visible ? "encore-loading-fade-in" : ""}`.trim()}
          style={{ transitionDuration: `${LOADING_FADE_MS}ms` }}
        >
          <LoadingArrows className={size === "lg" ? "h-16 w-16" : "h-8 w-8"} />
          <span className="sr-only">{label}</span>
        </div>
      ) : null}
    </div>
  );
}
