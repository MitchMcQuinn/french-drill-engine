import {
  PRACTICE_CLOZE_ACCENT_CLASS,
  PRACTICE_INPUT_INSTRUCTION_CLASS,
  practiceInputInstructionParts,
} from "@/lib/practice-ux";

export function PracticeInputInstruction({
  tenseCode,
  chrome = false,
}: {
  tenseCode: string;
  chrome?: boolean;
}) {
  const { lead, tense } = practiceInputInstructionParts(tenseCode);
  return (
    <p
      {...(chrome ? { "data-practice-chrome": "input-instruction" } : {})}
      className={PRACTICE_INPUT_INSTRUCTION_CLASS}
    >
      {lead}
      <span data-practice-tense-mood className={PRACTICE_CLOZE_ACCENT_CLASS}>
        {tense}
      </span>
      .
    </p>
  );
}
