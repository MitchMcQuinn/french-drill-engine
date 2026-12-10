"use client";

import React from "react";
import { PhraseGlossSpan } from "@/components/PhraseGlossSpan";
import {
  CLOZE_INPUT_FULL_MAX_CH,
  CLOZE_INPUT_MAX_CH,
  CLOZE_INPUT_MIN_CH,
  PRACTICE_CLOZE_BLANK_CLASS,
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
  const cap = fullWidth ? CLOZE_INPUT_FULL_MAX_CH : CLOZE_INPUT_MAX_CH;
  return (
    <input
      {...rest}
      {...predictive}
      ref={inputRef}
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
        minWidth: fullWidth ? "12ch" : `${CLOZE_INPUT_MIN_CH}ch`,
        maxWidth: fullWidth ? "100%" : `min(100%, ${cap}ch)`,
        width: "auto",
      }}
      className="inline-block max-w-full align-baseline overflow-x-auto border-0 border-b-[3px] border-yellow-400 bg-transparent px-0.5 font-[inherit] text-[length:inherit] leading-[inherit] text-white caret-white placeholder:text-yellow-400/70 focus:border-white focus:outline-none disabled:opacity-60"
    />
  );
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
