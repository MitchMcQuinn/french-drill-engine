"use client";

import React from "react";
import { PhraseGlossSpan } from "@/components/PhraseGlossSpan";
import {
  PRACTICE_CLOZE_ACCENT_CLASS,
  PRACTICE_CLOZE_BLANK_CLASS,
  clozePromptParts,
} from "@/lib/practice-ux";
import {
  annotatePhraseGlosses,
  type PhraseGlossTarget,
} from "@/lib/practice-phrase-gloss";

export function ClozePrompt({
  text,
  glossTargets = [],
  className,
  ...rest
}: React.HTMLAttributes<HTMLParagraphElement> & {
  text: string;
  glossTargets?: PhraseGlossTarget[];
}) {
  return (
    <p className={className} {...rest}>
      {clozePromptParts(text).map((part, index) => {
        if (part.kind === "blank") {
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
        if (part.kind === "negation") {
          return (
            <span key={index} data-cloze-negation className={PRACTICE_CLOZE_ACCENT_CLASS}>
              {part.text}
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
