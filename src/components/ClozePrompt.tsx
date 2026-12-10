"use client";

import React, { useLayoutEffect, useState } from "react";
import { PhraseGlossSpan } from "@/components/PhraseGlossSpan";
import {
  CLOZE_INPUT_MIN_CH,
  PRACTICE_CLOZE_BLANK_CLASS,
  clozeInputMaxPx,
  clozePromptParts,
  type ClozePromptPart,
} from "@/lib/practice-ux";
import {
  annotatePhraseGlosses,
  type PhraseGlossTarget,
} from "@/lib/practice-phrase-gloss";

export function ClozeBlankInput({
  value,
  onChange,
  disabled,
  inputRef,
  onFocus,
  onBlur,
  id,
  fullWidth = false,
  placeholder,
  ariaLabel,
  predictive,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  fullWidth?: boolean;
  ariaLabel: string;
  predictive?: React.InputHTMLAttributes<HTMLInputElement>;
}) {
  const [node, setNode] = useState<HTMLInputElement | null>(null);
  const maxPx = useClozeInputMax(node);
  const minWidth =
    maxPx == null
      ? fullWidth
        ? "12ch"
        : `${CLOZE_INPUT_MIN_CH}ch`
      : `min(${fullWidth ? "12ch" : `${CLOZE_INPUT_MIN_CH}ch`}, ${maxPx}px)`;
  return (
    <input
      {...rest}
      {...predictive}
      ref={(element) => {
        setNode((current) => (current === element ? current : element));
        assignInputRef(inputRef, element);
      }}
      id={id}
      type="text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onFocus={onFocus}
      onBlur={onBlur}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      style={{
        fieldSizing: "content",
        minWidth,
        maxWidth: maxPx == null ? `${CLOZE_INPUT_MIN_CH}ch` : `${maxPx}px`,
        width: "auto",
      }}
      className="inline-block max-w-full align-baseline overflow-x-auto border-0 border-b-[3px] border-yellow-400 bg-transparent px-0.5 font-[inherit] text-[length:inherit] leading-[inherit] text-white caret-white placeholder:text-yellow-400/70 focus:border-white focus:outline-none disabled:opacity-60"
    />
  );
}

function assignInputRef(
  ref: React.Ref<HTMLInputElement> | undefined,
  element: HTMLInputElement | null
) {
  if (typeof ref === "function") {
    ref(element);
    return;
  }
  if (ref) ref.current = element;
}

/** Cap the blank at the free space on its line, after whatever words precede it. */
function useClozeInputMax(node: HTMLInputElement | null): number | null {
  const [maxPx, setMaxPx] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!node) return;
    const parent = node.parentElement;
    if (!parent) return;

    const measure = () => {
      const previous = node.style.maxWidth;
      node.style.maxWidth = `${CLOZE_INPUT_MIN_CH}ch`;
      const parentStyle = getComputedStyle(parent);
      const inputStyle = getComputedStyle(node);
      const parentRect = parent.getBoundingClientRect();
      const inputRect = node.getBoundingClientRect();
      const next = clozeInputMaxPx({
        containerClientWidth: parent.clientWidth,
        paddingLeft: parsePx(parentStyle.paddingLeft),
        paddingRight: parsePx(parentStyle.paddingRight),
        borderLeft: parsePx(parentStyle.borderLeftWidth),
        containerLeft: parentRect.left,
        inputLeft: inputRect.left,
        inputPaddingX: parsePx(inputStyle.paddingLeft) + parsePx(inputStyle.paddingRight),
      });
      node.style.maxWidth = previous;
      setMaxPx((current) => (current != null && Math.abs(current - next) <= 1 ? current : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [node]);

  return maxPx;
}

function parsePx(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function ClozePrompt({
  text,
  glossTargets = [],
  className,
  renderBlank,
  ...rest
}: React.HTMLAttributes<HTMLParagraphElement> & {
  text: string;
  glossTargets?: PhraseGlossTarget[];
  renderBlank?: (index: number, part: Extract<ClozePromptPart, { kind: "blank" }>) => React.ReactNode;
}) {
  let blankIndex = 0;
  return (
    <p className={className} {...rest}>
      {clozePromptParts(text).map((part, index) => {
        if (part.kind === "blank") {
          const ordinal = blankIndex;
          blankIndex += 1;
          if (renderBlank) {
            return <React.Fragment key={index}>{renderBlank(ordinal, part)}</React.Fragment>;
          }
          return (
            <span
              key={index}
              data-cloze-blank
              className={PRACTICE_CLOZE_BLANK_CLASS}
              style={{ minWidth: `${Math.max(5, part.width) * 0.55}em` }}
              aria-label="blank"
            >
              &nbsp;
            </span>
          );
        }
        const segments = annotatePhraseGlosses(part.text, glossTargets);
        return (
          <React.Fragment key={index}>
            {segments.map((segment, segIndex) => {
              if (segment.kind === "gloss") {
                return (
                  <PhraseGlossSpan
                    key={`${index}-${segIndex}`}
                    text={segment.text}
                    gloss={segment.gloss}
                    category={segment.category}
                    targetId={segment.targetId}
                  />
                );
              }
              return (
                <React.Fragment key={`${index}-${segIndex}`}>{segment.text}</React.Fragment>
              );
            })}
          </React.Fragment>
        );
      })}
    </p>
  );
}
