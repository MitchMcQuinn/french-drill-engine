"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import {
  INSTALL_APP_BLURB,
  INSTALL_APP_LABEL,
  isIosDevice,
  isStandaloneDisplay,
  type InstallPromptEvent,
} from "@/lib/pwa-install";

export function InstallAppBanner() {
  const [visible, setVisible] = useState(false);
  const [howto, setHowto] = useState(false);
  const [ios, setIos] = useState(false);
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandaloneDisplay()) return;
    setVisible(true);
    setIos(isIosDevice());

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setVisible(false);
      setHowto(false);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const media = window.matchMedia("(display-mode: standalone)");
    const onMode = () => {
      if (isStandaloneDisplay()) onInstalled();
    };
    media.addEventListener("change", onMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener("change", onMode);
    };
  }, []);

  if (!visible) return null;

  const install = async () => {
    if (promptEvent) {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setPromptEvent(null);
      if (choice.outcome === "accepted") setVisible(false);
      return;
    }
    setHowto(true);
  };

  return (
    <div
      data-install-app-banner
      role="region"
      aria-label={INSTALL_APP_LABEL}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-black/95 backdrop-blur"
    >
      <div className="mx-auto flex max-w-md flex-col gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className={`flex gap-3 ${howto ? "flex-col items-start" : "items-center"}`}>
          <p className="min-w-0 flex-1 text-left text-sm text-zinc-300">{INSTALL_APP_BLURB}</p>
          <button
            type="button"
            data-install-app-button
            onClick={() => void install()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            <Download className="h-3.5 w-3.5" />
            {INSTALL_APP_LABEL}
          </button>
        </div>
        {howto ? (
          <ol
            data-install-app-howto
            className="list-decimal space-y-1 pl-4 text-left text-xs leading-5 text-zinc-400"
          >
            {ios ? (
              <>
                <li>Tap the Share button in Safari.</li>
                <li>Choose Add to Home Screen.</li>
                <li>Tap Add. Encore opens as its own app after that.</li>
              </>
            ) : (
              <>
                <li>Open the browser menu (⋮) or the install icon in the address bar.</li>
                <li>Choose Install Encore or Install app.</li>
                <li>Open Encore from your home screen or app list. This banner stays off there.</li>
              </>
            )}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
