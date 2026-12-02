/** Two chasing circular arrows: ENCORE yellow on top, white below. */
export function LoadingArrows({ className = "" }: { className?: string }) {
  return (
    <svg
      data-app-loading-arrows
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`encore-loading-arrows ${className}`.trim()}
    >
      <path
        d="M 15.1 25.8 A 18 18 0 0 1 48.4 24.7"
        stroke="#facc15"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 52.6 20.9 L 49.7 28.8 L 43.8 22.7"
        stroke="#facc15"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 48.9 38.2 A 18 18 0 0 1 15.6 39.3"
        stroke="#ffffff"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 11.4 43.1 L 14.3 35.2 L 20.2 41.3"
        stroke="#ffffff"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PageLoading({
  label,
  className = "min-h-[calc(100vh-8rem)]",
  size = "lg",
}: {
  label: string;
  className?: string;
  size?: "sm" | "lg";
}) {
  return (
    <div
      data-app-loading
      role="status"
      aria-label={label}
      className={`flex items-center justify-center ${className}`.trim()}
    >
      <LoadingArrows className={size === "lg" ? "h-16 w-16" : "h-8 w-8"} />
      <span className="sr-only">{label}</span>
    </div>
  );
}
