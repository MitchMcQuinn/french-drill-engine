"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { forceAppViewRepaint } from "@/lib/loading-ux";
import {
  afterNextPaint,
  setViewTransitionLocked,
  VIEW_NAVIGATION_SAFETY_MS,
  VIEW_NAVIGATION_START_EVENT,
} from "@/lib/view-ux";

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sameAppPath(url: URL, pathname: string): boolean {
  return url.pathname === pathname && url.search === window.location.search;
}

function pathWithSearch(url: URL): string {
  return `${url.pathname}${url.search}`;
}

/**
 * Snapshot the current view, then run a sequential View Transition:
 * A fades out fully → brief empty hold → B fades in (no crossfade).
 * Next.js layout `children` is a live slot, so we cannot keep the previous
 * page by holding that element in state — VT paints it.
 *
 * Resolve the update callback only after the navigated pathname is committed
 * and painted, so B is never a stale copy of A.
 */
export function useViewTransitionClicks() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const pendingRef = useRef<{
    path: string;
    search: string;
    generation: number;
    resolve: () => void;
  } | null>(null);
  const activeVtRef = useRef(false);
  const generationRef = useRef(0);

  pathnameRef.current = pathname;

  useLayoutEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.path !== pathname) return;
    if (pending.search !== window.location.search) return;
    const generation = pending.generation;
    pendingRef.current = null;
    void afterNextPaint().then(() => {
      if (generationRef.current !== generation) return;
      pending.resolve();
    });
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (prefersReducedMotion()) return;
      if (typeof document.startViewTransition !== "function") return;
      // One transition at a time — overlapping VT + React remounts flash.
      if (activeVtRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const link = (event.target as Element | null)?.closest?.("a");
      if (!link || link.hasAttribute("download") || link.getAttribute("target") === "_blank") {
        return;
      }
      const hrefAttr = link.getAttribute("href");
      if (!hrefAttr || hrefAttr.startsWith("#") || hrefAttr.startsWith("mailto:")) return;
      if (hrefAttr.startsWith("/api/")) return;

      let url: URL;
      try {
        url = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (sameAppPath(url, pathnameRef.current)) return;

      // Capture phase: own the navigation so Link/menu handlers cannot mutate
      // the live DOM before A is snapshotted or before B is ready.
      event.preventDefault();
      event.stopPropagation();

      const href = pathWithSearch(url);
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      activeVtRef.current = true;
      setViewTransitionLocked(true);

      const transition = document.startViewTransition(async () => {
        // Old snapshot already captured. Safe to close chrome that would
        // otherwise re-render A mid-transition (looks like fade-out → fade-in).
        document.dispatchEvent(new Event(VIEW_NAVIGATION_START_EVENT));

        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(safety);
            resolve();
          };
          const safety = window.setTimeout(finish, VIEW_NAVIGATION_SAFETY_MS);
          pendingRef.current = {
            path: url.pathname,
            search: url.search,
            generation,
            resolve: finish,
          };
          router.push(href);

          // If the path was already current somehow (stale ref), finish after paint.
          if (
            pathnameRef.current === url.pathname &&
            window.location.search === url.search
          ) {
            void afterNextPaint().then(finish);
          }
        });

        // One more paint after resolve so late client trees are in the snapshot.
        await afterNextPaint();
      });

      void transition.finished.finally(() => {
        if (generationRef.current === generation) {
          activeVtRef.current = false;
          setViewTransitionLocked(false);
          // Scroll-only paint kick; never toggles view-transition-name.
          forceAppViewRepaint();
        }
      });
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [router]);
}

export function ViewStage({
  pathname,
  children,
}: {
  pathname: string;
  children: ReactNode;
}) {
  return (
    <div data-app-view={pathname} className="app-view-transition">
      {children}
    </div>
  );
}
