/** ATLAS — Role-Aware Mobile-First shadcn/ui Shell (Admin Command Center vs Consumer Workspace) */

import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  Activity,
  FileText,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  Pin,
  PinOff,
  Settings,
  Shield,
  Sun,
} from 'lucide-react';
import { AtlasLogo } from '@/components/AtlasLogo';
import { PwaInstallOverlay } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Toaster } from '@/components/ui/sonner';
import { PwaInstallProvider } from '@/hooks/usePwaInstall';
import { useAuthMe, useHealth } from '@/lib/api';
import { applyAppearanceToDocument, type NavStyleId } from '@/lib/appearance';
import { cn } from '@/lib/utils';
import { useAuthStore, useUIStore } from '@/stores';
import {
  AdminPage,
  AnalyticsPage,
  ChatPage,
  DocumentsPage,
  LoginPage,
  SettingsPage,
} from '@/pages';

function useNavItems() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = Boolean(user?.isSuperAdmin);

  // Admin ('sagar') gets the full Operations Command Center, RBAC & Multi-Model Router.
  // Consumer users get Chat, Documents, and personal Appearance preferences (zero admin controls).
  const items = isAdmin
    ? [
        { to: '/analytics', label: 'Command', shortLabel: 'Command', icon: Activity, end: false },
        { to: '/', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare, end: true },
        { to: '/documents', label: 'Documents', shortLabel: 'Docs', icon: FileText, end: false },
        { to: '/admin', label: 'Access', shortLabel: 'Access', icon: Shield, end: false },
        { to: '/settings', label: 'Settings', shortLabel: 'Settings', icon: Settings, end: false },
      ]
    : [
        { to: '/', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare, end: true },
        { to: '/documents', label: 'Documents', shortLabel: 'Docs', icon: FileText, end: false },
        { to: '/settings', label: 'Appearance', shortLabel: 'Theme', icon: Palette, end: false },
      ];

  return { items, isAdmin };
}

function getNavItemClasses(isActive: boolean, navStyle: NavStyleId): string {
  const base =
    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all duration-200 active:scale-[0.98]';
  if (!isActive) {
    return cn(base, 'text-muted-foreground hover:bg-card/70 hover:text-foreground');
  }
  switch (navStyle) {
    case 'pill':
      return cn(base, 'bg-primary/12 text-primary font-semibold');
    case 'bar':
      return cn(
        base,
        'bg-card/80 text-foreground before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:h-5 before:w-1 before:rounded-r-full before:bg-primary'
      );
    case 'solid':
      return cn(base, 'bg-primary text-primary-foreground shadow-sm shadow-primary/25');
    case 'card':
    default:
      return cn(base, 'bg-card text-foreground shadow-sm ring-1 ring-border/75');
  }
}

function DesktopSidebar() {
  const { theme, setTheme, appearance, sidebarPinned, toggleSidebarPinned } = useUIStore();
  const { user, logout } = useAuthStore();
  const { data: health } = useHealth();
  const { items } = useNavItems();
  const isHealthy = health?.status === 'healthy';
  const isFloating = appearance.sidebarStyle === 'floating';

  const [isPeeking, setIsPeeking] = useState(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const initials = (user?.displayName || user?.username || 'A')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const clearTimers = () => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  // Edge sensor hover: short 70ms intentional settle prevents accidental brush triggers
  const handleEdgeEnter = () => {
    if (sidebarPinned) return;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (!isPeeking && !openTimerRef.current) {
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setIsPeeking(true);
      }, 70);
    }
  };

  const handleSidebarEnter = () => {
    clearTimers();
    if (!sidebarPinned) setIsPeeking(true);
  };

  // Hover-out grace period (280ms) prevents abrupt closing on slight cursor slips
  const handleSidebarLeave = () => {
    if (sidebarPinned) return;
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsPeeking(false);
    }, 280);
  };

  useEffect(() => () => clearTimers(), []);

  // Global keyboard shortcut: Cmd+B / Ctrl+B to pin / unpin sidebar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebarPinned();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebarPinned]);

  // If user unpins while hovering, keep it gently visible until mouse leaves
  const handlePinClick = () => {
    clearTimers();
    if (sidebarPinned) {
      setIsPeeking(true);
    } else {
      setIsPeeking(false);
    }
    toggleSidebarPinned();
  };

  const isVisible = sidebarPinned || isPeeking;

  const sidebarInner = (
    <>
      {/* Brand Header */}
      <div className="flex h-14 items-center gap-2.5 px-4 shrink-0">
        <div className="shrink-0 transition-transform duration-300 hover:scale-105">
          <AtlasLogo size="sm" />
        </div>
        <div className="flex flex-col leading-none min-w-0">
          <span className="font-display text-[15px] font-semibold tracking-tight">Atlas</span>
          <span className="text-[11px] text-muted-foreground mt-0.5 truncate">
            {user?.isSuperAdmin ? 'Admin Console' : 'Knowledge Base'}
          </span>
        </div>
        <span
          title={health ? `System ${health.status}` : 'Checking health...'}
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border shrink-0',
            health
              ? isHealthy
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400'
              : 'border-border bg-muted text-muted-foreground'
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              health
                ? isHealthy
                  ? 'bg-emerald-500 atlas-live-dot'
                  : 'bg-amber-500'
                : 'bg-muted-foreground/50'
            )}
          />
          {health ? (isHealthy ? 'Live' : 'Setup') : '...'}
        </span>
      </div>

      <Separator className="opacity-60" />

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 px-3 py-3 overflow-y-auto" aria-label="Primary navigation">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => {
              if (!sidebarPinned) {
                clearTimers();
                setIsPeeking(false);
              }
            }}
            className={({ isActive }) => getNavItemClasses(isActive, appearance.navStyle)}
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={cn(
                    'h-[17px] w-[17px] shrink-0 transition-transform duration-200 group-hover:scale-110',
                    isActive
                      ? appearance.navStyle === 'solid'
                        ? 'text-primary-foreground'
                        : 'text-primary'
                      : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                <span className="truncate">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <Separator className="opacity-60" />

      {/* Clean Footer: User, Theme Switcher & Pin Toggle */}
      {user && (
        <div className="p-3 space-y-2 shrink-0">
          <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/85 px-2.5 py-2 shadow-sm">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-semibold">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">{user.displayName}</p>
              <div className="flex flex-wrap gap-1 mt-0.5">
                {user.roles.slice(0, 2).map((r) => (
                  <Badge
                    key={r}
                    variant="secondary"
                    className={cn(
                      'text-[10px] font-mono px-1.5 py-0 border-0',
                      user.isSuperAdmin && 'bg-primary/10 text-primary'
                    )}
                  >
                    {r}
                  </Badge>
                ))}
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/80 p-1">
            {(
              [
                { value: 'light', label: 'Light', icon: Sun },
                { value: 'system', label: 'Auto', icon: Monitor },
                { value: 'dark', label: 'Dark', icon: Moon },
              ] as const
            ).map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                title={`Theme: ${label}`}
                className={cn(
                  'flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-all duration-200 active:scale-95',
                  theme === value
                    ? 'bg-card text-primary shadow-sm ring-1 ring-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                )}
                aria-label={`Set theme to ${label}`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          {/* Pin / Unpin Button right below the sidebar controls */}
          <button
            type="button"
            onClick={handlePinClick}
            title={
              sidebarPinned
                ? 'Unpin sidebar (auto-hide when cursor leaves · ⌘B)'
                : 'Pin sidebar in place (⌘B)'
            }
            aria-label={sidebarPinned ? 'Unpin sidebar' : 'Pin sidebar'}
            className={cn(
              'group flex h-9 w-full items-center justify-between rounded-xl border px-3 text-xs font-medium transition-all duration-200 active:scale-[0.98]',
              sidebarPinned
                ? 'border-primary/35 bg-primary/10 text-primary hover:bg-primary/15'
                : 'border-border/75 bg-card/75 text-muted-foreground hover:bg-card hover:text-foreground hover:border-primary/35'
            )}
          >
            <span className="flex items-center gap-2">
              {sidebarPinned ? (
                <PinOff className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:scale-110" />
              ) : (
                <Pin className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:-rotate-12 group-hover:scale-110" />
              )}
              <span>{sidebarPinned ? 'Pinned · Unpin' : 'Pin sidebar'}</span>
            </span>
            <kbd className="rounded-md bg-muted/90 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ⌘B
            </kbd>
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      {/* Docked Layout Spacer: 248px when pinned, 0px when auto-hidden (100% full-bleed canvas!) */}
      <div
        className={cn(
          'atlas-sidebar-dock hidden md:block shrink-0',
          sidebarPinned ? (isFloating ? 'w-[258px]' : 'w-[248px]') : 'w-0'
        )}
      />

      {/* Magnetic Left-Edge Hover Zone + Minimal Whisper Edge Handle (visible only when unpinned & closed) */}
      {!sidebarPinned && (
        <div
          onMouseEnter={handleEdgeEnter}
          onMouseLeave={handleSidebarLeave}
          onClick={() => {
            clearTimers();
            setIsPeeking(true);
          }}
          aria-label="Hover or click to open sidebar"
          className={cn(
            'group fixed inset-y-0 left-0 z-40 hidden md:flex items-center w-5 cursor-pointer',
            isPeeking && 'pointer-events-none'
          )}
        >
          <span
            className={cn(
              'atlas-edge-pill ml-1.5 w-1 h-12 rounded-full bg-foreground/20 dark:bg-white/25',
              'group-hover:w-1.5 group-hover:h-16 group-hover:bg-primary group-hover:shadow-[0_0_16px_hsl(var(--primary)/0.65)]',
              isPeeking ? 'opacity-0 -translate-x-2' : 'opacity-80 translate-x-0'
            )}
          />
        </div>
      )}

      {/* Subtle Ambient Scrim when Floating Peek Sidebar is Open */}
      {!sidebarPinned && (
        <div
          aria-hidden="true"
          className={cn(
            'fixed inset-0 z-40 hidden md:block pointer-events-none bg-black/[0.06] dark:bg-black/25 transition-opacity duration-300',
            isPeeking ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}

      {/* Single Persistent Sidebar Panel — Glides Off-Canvas on Hover-Out OR Anchors Cleanly When Pinned */}
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        className={cn(
          'atlas-sidebar-drawer fixed z-50 hidden md:flex flex-col bg-sidebar/95 backdrop-blur-xl',
          sidebarPinned
            ? isFloating
              ? 'left-2.5 top-2.5 bottom-2.5 w-[244px] rounded-2xl border border-border/75 shadow-lg shadow-black/[0.06] dark:shadow-black/35'
              : 'left-0 top-0 bottom-0 w-[248px] rounded-none border-r border-border/70 shadow-none'
            : 'left-2.5 top-2.5 bottom-2.5 w-[252px] rounded-2xl border border-border/80 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.28)] dark:shadow-[0_28px_70px_-12px_rgba(0,0,0,0.72)]',
          isVisible
            ? 'translate-x-0 opacity-100 pointer-events-auto'
            : '-translate-x-[112%] opacity-0 pointer-events-none'
        )}
      >
        {sidebarInner}
      </aside>
    </>
  );
}

function RouteAwareToaster() {
  const location = useLocation();
  return <Toaster pathname={location.pathname} />;
}

function AnimatedRoutes({ isAdmin }: { isAdmin: boolean }) {
  const location = useLocation();
  return (
    <div key={location.pathname} className="atlas-page-enter flex-1 min-h-0 flex flex-col overflow-hidden">
      <Routes location={location}>
        <Route path="/" element={<ChatPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/analytics" element={isAdmin ? <AnalyticsPage /> : <Navigate to="/" replace />} />
        <Route path="/admin" element={isAdmin ? <AdminPage /> : <Navigate to="/" replace />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </div>
  );
}

function MobileBottomNav() {
  const { items } = useNavItems();
  return (
    <nav
      className="md:hidden shrink-0 border-t border-border/70 bg-card/90 backdrop-blur-md pb-safe z-30"
      aria-label="Mobile navigation"
    >
      <div
        className="grid h-14"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map(({ to, shortLabel, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-primary' : 'text-muted-foreground'
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                    isActive && 'bg-primary/12'
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span>{shortLabel}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function App() {
  const theme = useUIStore((s) => s.theme);
  const appearance = useUIStore((s) => s.appearance);
  const { token, setUser } = useAuthStore();
  const { data: freshUser } = useAuthMe(Boolean(token));
  const { isAdmin } = useNavItems();

  useEffect(() => {
    if (freshUser) setUser(freshUser);
  }, [freshUser, setUser]);

  useEffect(() => {
    applyAppearanceToDocument(theme, appearance);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      const state = useUIStore.getState();
      if (state.theme === 'system') applyAppearanceToDocument('system', state.appearance);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme, appearance]);

  if (!token) {
    return (
      <PwaInstallProvider>
        <LoginPage />
        <PwaInstallOverlay />
        <Toaster pathname="/login" />
      </PwaInstallProvider>
    );
  }

  return (
    <PwaInstallProvider>
      <BrowserRouter>
        <div className="flex h-[100dvh] w-full flex-col md:flex-row overflow-hidden bg-background text-foreground">
          <DesktopSidebar />
          <main className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            <AnimatedRoutes isAdmin={isAdmin} />
          </main>
          <MobileBottomNav />
          <PwaInstallOverlay />
          <RouteAwareToaster />
        </div>
      </BrowserRouter>
    </PwaInstallProvider>
  );
}

export default App;
