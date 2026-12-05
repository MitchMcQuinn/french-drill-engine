export const INSTALL_APP_LABEL = "Install the app";
export const INSTALL_APP_BLURB = "Add Encore to your home screen. No App Store needed.";

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type MediaMatches = (query: string) => boolean;

export function isStandaloneDisplay(
  media: MediaMatches = defaultMedia,
  iosStandalone = defaultIosStandalone()
): boolean {
  return (
    iosStandalone ||
    media("(display-mode: standalone)") ||
    media("(display-mode: fullscreen)")
  );
}

export function isIosDevice(userAgent = defaultUserAgent()): boolean {
  return /iphone|ipad|ipod/i.test(userAgent);
}

function defaultMedia(query: string): boolean {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}

function defaultIosStandalone(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function defaultUserAgent(): string {
  return typeof navigator === "undefined" ? "" : navigator.userAgent;
}
