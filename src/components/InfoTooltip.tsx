"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle } from "lucide-react";

interface InfoTooltipProps {
  text: string;
  label?: string;
  className?: string;
}

interface Coords {
  top: number;
  left: number;
  ready: boolean;
}

export function InfoTooltip({ text, label = "More info", className = "" }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<Coords>({ top: 0, left: 0, ready: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tooltipRef.current;
    if (!trigger || !tip) return;

    const margin = 12;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const tr = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const tipW = tipRect.width || 260;
    const tipH = tipRect.height || 64;

    // Horizontally center over trigger, then clamp strictly within viewport margins
    let left = tr.left + tr.width / 2 - tipW / 2;
    left = Math.max(margin, Math.min(vw - tipW - margin, left));

    // Prefer placing below; if that would overflow bottom, flip above
    let top = tr.bottom + gap;
    if (top + tipH > vh - margin) {
      const above = tr.top - tipH - gap;
      if (above >= margin) {
        top = above;
      } else {
        // Fallback: clamp inside viewport height
        top = Math.max(margin, Math.min(vh - tipH - margin, top));
      }
    }

    setCoords({ top, left, ready: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((c) => (c.ready ? { ...c, ready: false } : c));
      return;
    }
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        tooltipRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <span className={`inline-flex items-center align-middle ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="inline-flex items-center justify-center rounded-full p-0.5 text-zinc-500 hover:text-white focus:text-white focus:outline-none transition-colors cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {mounted &&
        open &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{
              position: "fixed",
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              maxWidth: "min(280px, calc(100vw - 24px))",
              opacity: coords.ready ? 1 : 0,
              pointerEvents: "none",
            }}
            className="z-[9999] rounded-lg border border-zinc-600 bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-100 shadow-2xl shadow-black/80 transition-opacity duration-100"
          >
            {text}
          </div>,
          document.body
        )}
    </span>
  );
}
