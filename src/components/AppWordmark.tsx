import { APP_NAME } from "@/lib/brand";

export function AppWordmark({ className = "" }: { className?: string }) {
  return (
    <span data-app-wordmark className={`font-wordmark leading-none ${className}`.trim()}>
      <span className="text-yellow-400">{APP_NAME.slice(0, 2).toUpperCase()}</span>
      <span className="text-white">{APP_NAME.slice(2).toUpperCase()}</span>
    </span>
  );
}
