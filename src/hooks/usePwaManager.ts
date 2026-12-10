import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function isRunningAsInstalledPwa(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia =
    window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
    window.matchMedia?.('(display-mode: standalone)')?.matches;
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
  return Boolean(standaloneMedia || iosStandalone);
}

export function usePwaManager() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningAsInstalledPwa());
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Automatically request fullscreen when launched as an installed PWA (or on first tap if browser requires gesture)
  useEffect(() => {
    if (!isInstalled) return;
    const enterFullscreen = () => {
      const el = document.documentElement;
      if (document.fullscreenElement || !el.requestFullscreen) return;
      void el.requestFullscreen().catch(() => {
        // Ignore on platforms like iOS Safari where standalone already hides chrome
      });
    };

    enterFullscreen();
    window.addEventListener('pointerdown', enterFullscreen, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', enterFullscreen);
    };
  }, [isInstalled]);

  const installApp = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
      return;
    }
    // Fallback guide for iPad Safari or browsers without beforeinstallprompt
    setShowIosGuide(true);
  }, [deferredPrompt]);

  return {
    isInstalled,
    canDirectInstall: Boolean(deferredPrompt),
    showInstallButton: !isInstalled,
    showIosGuide,
    closeIosGuide: () => setShowIosGuide(false),
    installApp,
  };
}
