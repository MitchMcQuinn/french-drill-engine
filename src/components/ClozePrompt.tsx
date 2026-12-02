import React from "react";
import {
  PRACTICE_CLOZE_ACCENT_CLASS,
  PRACTICE_CLOZE_BLANK_CLASS,
  clozePromptParts,
} from "@/lib/practice-ux";

export function ClozePrompt({
  text,
  className,
  ...rest
}: React.HTMLAttributes<HTMLParagraphElement> & { text: string }) {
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
        return <React.Fragment key={index}>{part.text}</React.Fragment>;
      })}
    </p>
  );
}
