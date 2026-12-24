/** Top-Right PWA Install Icon Button, Floating Install Popup Banner & Install Guide Dialog */

import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { AtlasLogo } from '@/components/AtlasLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { cn } from '@/lib/utils';

/** Compact top-right corner Install App button (automatically hides when already installed as PWA) */
export function PwaInstallButton({ className }: { className?: string }) {
  const { isInstalled, canNativeInstall, triggerInstall } = usePwaInstall();

  if (isInstalled) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={triggerInstall}
      className={cn(
        'h-8 gap-1.5 rounded-xl border-border/70 bg-card/85 px-2.5 text-xs font-medium shadow-none hover:bg-muted/70 shrink-0',
        canNativeInstall && 'border-primary/35 bg-primary/8 text-primary hover:bg-primary/15 hover:text-primary',
        className
      )}
      title="Install Atlas app on your device"
      aria-label="Install Atlas app"
    >
      <Download className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden sm:inline">Install App</span>
    </Button>
  );
}

/** Floating non-intrusive PWA install popup + detailed platform install guide dialog */
export function PwaInstallOverlay() {
  const {
    isInstalled,
    canNativeInstall,
    platform,
    bannerOpen,
    dialogOpen,
    setDialogOpen,
    dismissBanner,
    triggerInstall,
  } = usePwaInstall();

  if (isInstalled) return null;

  return (
    <>
      {/* Floating Install Popup Card */}
      {bannerOpen && !dialogOpen && (
        <div
          role="dialog"
          aria-label="Install Atlas app"
          className="fixed bottom-16 md:bottom-5 right-3 sm:right-5 z-50 w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl border bg-card/95 backdrop-blur-md p-4 shadow-xl animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-start gap-3">
            <AtlasLogo size="md" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-semibold tracking-tight">Install Atlas</h3>
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    PWA
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={dismissBanner}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-label="Dismiss install prompt"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Install Atlas as a standalone desktop or mobile app for instant launch and a full-screen knowledge workspace.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" className="h-8 text-xs flex-1" onClick={triggerInstall}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {canNativeInstall ? 'Install Atlas' : 'How to Install'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs text-muted-foreground"
                  onClick={dismissBanner}
                >
                  Not now
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Install Atlas Dialog (Direct native install OR crisp browser/iOS instructions) */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-left">
            <div className="flex items-center gap-3 mb-1">
              <AtlasLogo size="lg" />
              <div>
                <DialogTitle className="text-base">Install Atlas App</DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Run Atlas like a native app right from your Dock, Desktop, or Home Screen.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-3 py-1 text-xs">
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'One-click launch' },
                { label: 'Full-screen UI' },
                { label: 'Offline shell' },
              ].map((perk) => (
                <div
                  key={perk.label}
                  className="flex items-center gap-1.5 rounded-lg border bg-muted/40 px-2.5 py-2 text-[11px] font-medium"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{perk.label}</span>
                </div>
              ))}
            </div>

            {canNativeInstall ? (
              <p className="text-muted-foreground leading-relaxed">
                Your browser supports instant installation. Click <strong>Install Now</strong> below to add <strong>Atlas</strong> to your device.
              </p>
            ) : platform === 'ios' ? (
              <div className="rounded-xl border bg-muted/30 p-3.5 space-y-2.5">
                <p className="font-medium text-foreground flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-primary" />
                  Install on iPhone / iPad (Safari)
                </p>
                <ol className="space-y-2 text-muted-foreground list-decimal list-inside">
                  <li className="leading-relaxed">
                    Tap the <Share className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> <strong>Share</strong> button in Safari&apos;s toolbar.
                  </li>
                  <li className="leading-relaxed">
                    Scroll down and tap <PlusSquare className="inline h-3.5 w-3.5 mx-0.5 text-foreground" /> <strong>Add to Home Screen</strong>.
                  </li>
                  <li className="leading-relaxed">
                    Confirm the name <strong>Atlas</strong> and tap <strong>Add</strong>.
                  </li>
                </ol>
              </div>
            ) : platform === 'safari' ? (
              <div className="rounded-xl border bg-muted/30 p-3.5 space-y-2">
                <p className="font-medium text-foreground">Install on macOS Safari</p>
                <ol className="space-y-1.5 text-muted-foreground list-decimal list-inside">
                  <li>Open <strong>File → Add to Dock...</strong> from the top menu bar (or click the Share icon).</li>
                  <li>Click <strong>Add</strong> to pin <strong>Atlas</strong> directly to your macOS Dock.</li>
                </ol>
              </div>
            ) : (
              <div className="rounded-xl border bg-muted/30 p-3.5 space-y-2">
                <p className="font-medium text-foreground">Install from Browser Menu (Chrome / Edge / Brave)</p>
                <ol className="space-y-1.5 text-muted-foreground list-decimal list-inside">
                  <li>Click the <strong>Install icon</strong> in the right side of the browser address bar, or open the browser menu (<strong>⋮</strong>).</li>
                  <li>Select <strong>Install Atlas...</strong> (or <strong>Cast, save, and share → Install page as app</strong>).</li>
                </ol>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
              Close
            </Button>
            {canNativeInstall && (
              <Button size="sm" onClick={triggerInstall}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Install Now
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
