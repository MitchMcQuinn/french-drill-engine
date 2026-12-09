import {
  PRACTICE_CLOZE_ACCENT_CLASS,
  PRACTICE_INPUT_INSTRUCTION_CLASS,
  practiceInputInstructionParts,
} from "@/lib/practice-ux";

export function PracticeInputInstruction({
  tenseCode,
  negative = false,
  chrome = false,
}: {
  tenseCode: string;
  /** When true, cue « à la forme négative » (yellow) before the tense. */
  negative?: boolean;
  chrome?: boolean;
}) {
  const { before, polarity, bridge, tense } = practiceInputInstructionParts(tenseCode, negative);
  return (
    <p
      {...(chrome ? { "data-practice-chrome": "input-instruction" } : {})}
      className={PRACTICE_INPUT_INSTRUCTION_CLASS}
    >
      {before}
      {polarity ? (
        <>
          <span data-practice-polarity className={PRACTICE_CLOZE_ACCENT_CLASS}>
            {polarity}
          </span>{" "}
        </>
      ) : null}
      {bridge}
      <span data-practice-tense-mood className={PRACTICE_CLOZE_ACCENT_CLASS}>
        {tense}
      </span>
      .
    </p>
  );
}
