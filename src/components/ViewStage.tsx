"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { forceAppViewRepaint } from "@/lib/loading-ux";

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sameAppPath(url: URL, pathname: string): boolean {
  return url.pathname === pathname && url.search === window.location.search;
}

/**
 * Snapshot the current view, then run a sequential View Transition:
 * A fades out fully → brief empty hold → B fades in (no crossfade).
 * Next.js layout `children` is a live slot, so we cannot keep the previous
 * page by holding that element in state — VT paints it.
 *
 * Resolve the update callback in useLayoutEffect (DOM already committed) so
 * the "new" snapshot is the navigated tree, not a half-painted intermediate.
 */
export function useViewTransitionClicks() {
  const router = useRouter();
  const pathname = usePathname();
  const pendingRef = useRef<{ path: string; resolve: () => void } | null>(null);
  const activeVtRef = useRef(false);

  useLayoutEffect(() => {
    const pending = pendingRef.current;
    if (!pending || pending.path !== pathname) return;
    pendingRef.current = null;
    pending.resolve();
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
      if (sameAppPath(url, pathname)) return;

      event.preventDefault();
      const href = `${url.pathname}${url.search}${url.hash}`;
      activeVtRef.current = true;
      const transition = document.startViewTransition(async () => {
        await new Promise<void>((resolve) => {
          const finish = () => {
            window.clearTimeout(safety);
            resolve();
          };
          const safety = window.setTimeout(finish, 1000);
          pendingRef.current = { path: url.pathname, resolve: finish };
          router.push(href);
        });
      });
      void transition.finished.finally(() => {
        activeVtRef.current = false;
        // Async admin panels (rerolls/catalog) may mount after the VT snapshot.
        forceAppViewRepaint();
      });
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pathname, router]);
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
