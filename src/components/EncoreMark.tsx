/** Flat fleur-de-lis. A French lily as the Encore mark — no "EN" letters. */
export function EncoreMark({ className }: { className?: string }) {
  return (
    <svg
      data-encore-mark
      viewBox="0 0 100 100"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M50 7 C 61 28 62 46 50 56 C 38 46 39 28 50 7 Z" />
      <path d="M48 35 C 36 22 20 22 12 35 C 6 44 12 55 28 56 C 38 56 46 52 49 46 Z" />
      <path d="M52 35 C 64 22 80 22 88 35 C 94 44 88 55 72 56 C 62 56 54 52 51 46 Z" />
      <rect x="35" y="51" width="30" height="12" rx="4" />
      <path d="M38 61 C 30 70 22 80 18 90 C 28 82 38 73 44 66 C 42 76 42 84 50 92 C 58 84 58 76 56 66 C 62 73 72 82 82 90 C 78 80 70 70 62 61 H38 Z" />
    </svg>
  );
}
