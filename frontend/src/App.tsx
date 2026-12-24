/** ATLAS — Role-Aware Mobile-First shadcn/ui Shell (Admin Command Center vs Consumer Workspace) */

import { useEffect } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  Activity,
  FileText,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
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
import type { Theme } from '@/lib/types';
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

function applyThemeClass(theme: Theme) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldDark);
}

function useNavItems() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = Boolean(user?.isSuperAdmin);

  // Admin ('sagar') gets the full Operations Command Center, RBAC & Multi-Model Router.
  // Consumer users get a clean, focused Chat & Documents workspace.
  const items = isAdmin
    ? [
        { to: '/analytics', label: 'Command', shortLabel: 'Command', icon: Activity, end: false },
        { to: '/', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare, end: true },
        { to: '/documents', label: 'Documents', shortLabel: 'Docs', icon: FileText, end: false },
        { to: '/admin', label: 'Access', shortLabel: 'Access', icon: Shield, end: false },
        { to: '/settings', label: 'Models', shortLabel: 'Models', icon: Settings, end: false },
      ]
    : [
        { to: '/', label: 'Chat', shortLabel: 'Chat', icon: MessageSquare, end: true },
        { to: '/documents', label: 'Documents', shortLabel: 'Docs', icon: FileText, end: false },
      ];

  return { items, isAdmin };
}

function DesktopSidebar() {
  const { theme, setTheme } = useUIStore();
  const { user, logout } = useAuthStore();
  const { data: health } = useHealth();
  const { items } = useNavItems();
  const isHealthy = health?.status === 'healthy';
  const initials = (user?.displayName || user?.username || 'A')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside className="hidden md:flex md:w-[236px] md:flex-col md:shrink-0 border-r border-border/70 bg-sidebar">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <AtlasLogo size="sm" />
        <div className="flex flex-col leading-none min-w-0">
          <span className="text-[15px] font-semibold tracking-tight">Atlas</span>
          <span className="text-[11px] text-muted-foreground mt-0.5 truncate">
            {user?.isSuperAdmin ? 'Admin Console' : 'Knowledge Base'}
          </span>
        </div>
        <span
          title={health ? `System ${health.status}` : 'Checking health...'}
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border',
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
              health ? (isHealthy ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-muted-foreground/50'
            )}
          />
          {health ? (isHealthy ? 'Live' : 'Setup') : '...'}
        </span>
      </div>

      <Separator className="opacity-60" />

      <nav className="flex-1 space-y-1 px-3 py-3" aria-label="Primary navigation">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all',
                isActive
                  ? 'bg-card text-foreground shadow-sm ring-1 ring-border/70'
                  : 'text-muted-foreground hover:bg-card/60 hover:text-foreground'
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors',
                    isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <Separator className="opacity-60" />

      {user && (
        <div className="p-3 space-y-2.5">
          <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/90 px-2.5 py-2 shadow-sm">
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
                className={cn(
                  'flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-all',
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
        </div>
      )}
    </aside>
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
  const { token, setUser } = useAuthStore();
  const { data: freshUser } = useAuthMe(Boolean(token));
  const { isAdmin } = useNavItems();

  useEffect(() => {
    if (freshUser) setUser(freshUser);
  }, [freshUser, setUser]);

  useEffect(() => {
    applyThemeClass(theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (useUIStore.getState().theme === 'system') applyThemeClass('system');
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  if (!token) {
    return (
      <PwaInstallProvider>
        <LoginPage />
        <PwaInstallOverlay />
        <Toaster position="top-center" richColors closeButton />
      </PwaInstallProvider>
    );
  }

  return (
    <PwaInstallProvider>
      <BrowserRouter>
        <div className="flex h-[100dvh] w-full flex-col md:flex-row overflow-hidden bg-background text-foreground">
          <DesktopSidebar />
          <main className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            <Routes>
              <Route path="/" element={<ChatPage />} />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/analytics" element={isAdmin ? <AnalyticsPage /> : <Navigate to="/" replace />} />
              <Route path="/admin" element={isAdmin ? <AdminPage /> : <Navigate to="/" replace />} />
              <Route path="/settings" element={isAdmin ? <SettingsPage /> : <Navigate to="/" replace />} />
            </Routes>
          </main>
          <MobileBottomNav />
          <PwaInstallOverlay />
          <Toaster position="top-center" richColors closeButton />
        </div>
      </BrowserRouter>
    </PwaInstallProvider>
  );
}

export default App;
