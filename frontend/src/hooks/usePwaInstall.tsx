/** Global PWA Install State Context — captures beforeinstallprompt and manages Install Popup */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

type PlatformKind = 'ios' | 'safari' | 'chromium' | 'other';

interface PwaInstallContextValue {
  isInstalled: boolean;
  canNativeInstall: boolean;
  platform: PlatformKind;
  bannerOpen: boolean;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  dismissBanner: () => void;
  triggerInstall: () => Promise<void>;
}

const DISMISS_KEY = 'atlas_pwa_banner_dismissed_at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const PwaInstallContext = createContext<PwaInstallContextValue | null>(null);

function detectPlatform(): PlatformKind {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos) return 'ios';
  const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua);
  if (isSafari) return 'safari';
  if (/Chrome|Chromium|Edg|Brave|OPR|Android/i.test(ua)) return 'chromium';
  return 'other';
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [bannerOpen, setBannerOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const platform = useMemo(() => detectPlatform(), []);

  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setIsInstalled(checkIsStandalone());
    mq?.addEventListener?.('change', onDisplayChange);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setBannerOpen(false);
      setDialogOpen(false);
      toast.success('Atlas installed successfully!');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      mq?.removeEventListener?.('change', onDisplayChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Auto-show non-intrusive install popup after short delay if not installed & not recently dismissed
  useEffect(() => {
    if (isInstalled) {
      setBannerOpen(false);
      return;
    }
    try {
      const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || '0');
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) {
        return;
      }
    } catch {
      // Ignore storage access restrictions
    }

    const timer = window.setTimeout(() => {
      setBannerOpen(true);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [isInstalled, deferredPrompt]);

  const dismissBanner = useCallback(() => {
    setBannerOpen(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
          setBannerOpen(false);
          setDialogOpen(false);
        }
      } catch {
        setDialogOpen(true);
      }
      return;
    }
    setBannerOpen(false);
    setDialogOpen(true);
  }, [deferredPrompt]);

  const value = useMemo<PwaInstallContextValue>(
    () => ({
      isInstalled,
      canNativeInstall: Boolean(deferredPrompt),
      platform,
      bannerOpen,
      dialogOpen,
      setDialogOpen,
      dismissBanner,
      triggerInstall,
    }),
    [isInstalled, deferredPrompt, platform, bannerOpen, dialogOpen, dismissBanner, triggerInstall]
  );

  return <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>;
}

export function usePwaInstall() {
  const ctx = useContext(PwaInstallContext);
  if (!ctx) {
    throw new Error('usePwaInstall must be used within PwaInstallProvider');
  }
  return ctx;
}
