/** Login & First-Run Super Admin ('sagar') Setup Screen */

import { useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { AtlasConstellationBg } from '@/components/AtlasConstellationBg';
import { AtlasLogo } from '@/components/AtlasLogo';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthLogin, useAuthSetup, useAuthStatus } from '@/lib/api';
import { useUIStore } from '@/stores';

export function LoginPage() {
  const { data: status, isLoading } = useAuthStatus();
  const setupMutation = useAuthSetup();
  const loginMutation = useAuthLogin();
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const needsSetup = status?.needsSetup ?? false;
  const superRole = status?.superAdminRole || 'sagar';
  const isBusy = setupMutation.isPending || loginMutation.isPending;
  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;

    try {
      if (needsSetup) {
        await setupMutation.mutateAsync({
          username: username.trim(),
          password,
          displayName: displayName.trim() || username.trim(),
          email: email.trim() || undefined,
        });
        toast.success(`Super Admin account created with '${superRole}' role`);
      } else {
        await loginMutation.mutateAsync({ username: username.trim(), password });
        toast.success('Signed in to Atlas');
      }
    } catch (err) {
      toast.error(needsSetup ? 'Setup failed' : 'Sign in failed', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col justify-between overflow-hidden bg-background text-foreground">
      {/* Full-bleed Accent-Aware Cartographic Topographic Contours & Dust Canvas */}
      <AtlasConstellationBg />

      {/* Quiet Editorial Top Bar */}
      <header className="relative z-20 flex items-center justify-between px-5 py-4 sm:px-8 sm:py-5">
        <div className="flex items-center gap-2.5">
          <AtlasLogo size="sm" />
          <span className="font-display text-sm font-semibold tracking-[0.14em] uppercase">
            Atlas
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="h-8 w-8 rounded-xl bg-card border-border text-muted-foreground hover:text-foreground"
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
          <DocsGuideButton />
          <PwaInstallButton />
        </div>
      </header>

      {/* Solid, Crisp Centered Login Card (100% opaque bg-card) */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-6">
        <div className="w-full max-w-[404px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_70px_-20px_rgba(0,0,0,0.28)] dark:shadow-[0_28px_80px_-16px_rgba(0,0,0,0.75)] atlas-fade-up">
          {/* Crisp top accent bar */}
          <div className="h-1 w-full bg-primary" />

          <div className="p-7 sm:p-8 space-y-6">
            {/* Header */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <AtlasLogo size="md" />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  LOCAL VAULT
                </span>
              </div>
              <div className="pt-2 space-y-1">
                <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground">
                  {needsSetup ? 'Initialize Atlas' : 'Sign in to Atlas'}
                </h1>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {needsSetup
                    ? 'Create your local Super Admin account to manage roles, spaces, and AI models.'
                    : 'Private Multimodal Knowledge Base & Role-Isolated Workspace'}
                </p>
              </div>
              {needsSetup && (
                <div className="pt-1">
                  <Badge
                    variant="secondary"
                    className="gap-1.5 text-xs bg-primary/12 text-primary border border-primary/20"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin role: <span className="font-mono font-semibold">{superRole}</span>
                  </Badge>
                </div>
              )}
            </div>

            {isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="username" className="text-xs font-medium text-foreground">
                    {needsSetup ? 'Admin Username' : 'Username or Email'}
                  </Label>
                  <Input
                    id="username"
                    autoComplete="username"
                    placeholder={needsSetup ? 'sagar' : 'Enter username'}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="h-10 rounded-xl bg-background border-border text-sm shadow-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:border-primary"
                    required
                  />
                </div>

                {needsSetup && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="displayName" className="text-xs font-medium text-foreground">
                        Display Name
                      </Label>
                      <Input
                        id="displayName"
                        placeholder="Sagar"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="h-10 rounded-xl bg-background border-border text-sm shadow-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:border-primary"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="email" className="text-xs font-medium text-foreground">
                        Email <span className="text-muted-foreground font-normal">(optional)</span>
                      </Label>
                      <Input
                        id="email"
                        type="email"
                        placeholder="sagar@company.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-10 rounded-xl bg-background border-border text-sm shadow-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:border-primary"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="password" className="text-xs font-medium text-foreground">
                    Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-10 rounded-xl bg-background border-border pr-10 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:border-primary"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  className="group mt-1 h-10 w-full rounded-xl text-sm font-semibold shadow-sm transition-all active:scale-[0.99]"
                  disabled={isBusy}
                >
                  {isBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  <span>{needsSetup ? 'Create Admin Account' : 'Sign In'}</span>
                  {!isBusy && (
                    <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  )}
                </Button>
              </form>
            )}
          </div>

          {/* Crisp grounded card footer */}
          <div className="flex items-center justify-between border-t border-border/70 bg-muted/30 px-7 sm:px-8 py-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3 text-primary/80" />
              <span>100% local · Space-isolated RBAC</span>
            </span>
            <span className="font-mono text-[10px] opacity-75">v2</span>
          </div>
        </div>
      </main>

      {/* Quiet bottom coordinate bar */}
      <footer className="relative z-10 flex items-center justify-between px-5 py-3 sm:px-8 text-[10.5px] font-mono text-muted-foreground/60">
        <span>IN-FOLDER SOVEREIGNTY</span>
        <span className="hidden sm:inline">HYBRID VECTOR · KNOWLEDGE GRAPH · OMNI-PARSE</span>
      </footer>
    </div>
  );
}
