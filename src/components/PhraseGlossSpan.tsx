"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PhraseGlossCategory } from "@/lib/practice-phrase-gloss";

interface PhraseGlossSpanProps {
  text: string;
  gloss: string;
  category: PhraseGlossCategory;
  targetId: string;
}

interface Coords {
  top: number;
  left: number;
  ready: boolean;
}

/** Inline content word; tap/click or hover reveals the lexicon English gloss. */
export function PhraseGlossSpan({ text, gloss, category, targetId }: PhraseGlossSpanProps) {
  const trimmed = gloss.trim();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<Coords>({ top: 0, left: 0, ready: false });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const lastPointerTypeRef = useRef("mouse");
  const open = trimmed.length > 0 && (hovered || pinned);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;
    const margin = 12;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tr = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const tipW = tipRect.width || 220;
    const tipH = tipRect.height || 40;
    let left = tr.left + tr.width / 2 - tipW / 2;
    left = Math.max(margin, Math.min(vw - tipW - margin, left));
    let top = tr.bottom + gap;
    if (top + tipH > vh - margin) {
      const above = tr.top - tipH - gap;
      if (above >= margin) top = above;
      else top = Math.max(margin, Math.min(vh - tipH - margin, top));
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
  }, [open, updatePosition, trimmed]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      setHovered(false);
      setPinned(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHovered(false);
        setPinned(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (!trimmed) {
    return <>{text}</>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-practice-chrome="phrase-gloss"
        data-phrase-gloss-category={category}
        data-phrase-gloss-id={targetId}
        className="cursor-pointer border-0 bg-transparent p-0 m-0 font-inherit text-inherit leading-inherit underline decoration-dotted decoration-yellow-400/70 underline-offset-[0.22em] hover:decoration-yellow-400 focus-visible:outline-none focus-visible:decoration-solid focus-visible:decoration-yellow-400"
        aria-label={`${text}: ${trimmed}`}
        aria-expanded={open}
        title={trimmed}
        onPointerDown={(e) => {
          lastPointerTypeRef.current = e.pointerType;
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setHovered(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setHovered(false);
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((prev) => !prev);
          if (lastPointerTypeRef.current !== "mouse") setHovered(false);
        }}
      >
        {text}
      </button>
      {mounted &&
        open &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            data-practice-chrome="phrase-gloss-tip"
            style={{
              position: "fixed",
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              maxWidth: "min(280px, calc(100vw - 24px))",
              opacity: coords.ready ? 1 : 0,
              pointerEvents: "none",
            }}
            className="z-[9999] rounded-lg border border-yellow-400/40 bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-100 shadow-2xl shadow-black/80 transition-opacity duration-100"
          >
            {trimmed}
          </div>,
          document.body
        )}
    </>
  );
}
