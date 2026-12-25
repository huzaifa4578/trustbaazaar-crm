"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function standalone() {
  const iosNavigator = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches ||
    iosNavigator.standalone === true;
}

function subscribe(onChange: () => void) {
  const query = window.matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function InstallCrm() {
  const inApp = useSyncExternalStore(subscribe, standalone, () => false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState<string | null>(null);

  useEffect(() => {
    const ready = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
    };
    const done = () => {
      setInstalled(true);
      setInstallEvent(null);
      setHelp(null);
    };
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    if (process.env.NODE_ENV === "production" && window.isSecureContext && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/crm-sw.js", { scope: "/", updateViaCache: "none" })
        .catch((error: unknown) => console.warn("CRM app installation worker unavailable", error));
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function install() {
    if (help) {
      setHelp(null);
      return;
    }
    const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const manual = isiOS
      ? "Open this CRM in Safari. Tap Share, then Add to Home Screen."
      : "Use your browser menu to install this site as an app or add it to your home screen.";
    if (!installEvent) {
      setHelp(manual);
      return;
    }
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      else setHelp(manual);
    } catch {
      setHelp(manual);
    } finally {
      setInstallEvent(null);
    }
  }

  if (inApp || installed) return null;
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => void install()}
        aria-expanded={!!help}
        aria-label="Install Trustbaazaar CRM"
        className="min-h-10 rounded-md border border-border bg-background px-2 text-xs font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary sm:px-3"
      >
        Install<span className="hidden sm:inline"> CRM</span>
      </button>
      {help && (
        <div className="absolute right-0 top-full z-50 mt-2 w-56 rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-md sm:w-64">
          <p role="status">{help}</p>
          <button type="button" onClick={() => setHelp(null)} className="mt-2 text-xs font-semibold text-primary underline">Close</button>
        </div>
      )}
    </div>
  );
}
