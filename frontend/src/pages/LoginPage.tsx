/** Login & First-Run Super Admin ('sagar') Setup Screen */

import { useState } from 'react';
import { toast } from 'sonner';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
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
  const [formError, setFormError] = useState<string | null>(null);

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
    setFormError(null);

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
      const msg = err instanceof Error ? err.message : 'Unable to sign in';
      setFormError(msg);
      toast.error(needsSetup ? 'Setup failed' : 'Sign in failed', { description: msg });
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col overflow-hidden bg-background text-foreground">
      {/* Subtle, Accent-Aware Architectural Contour & Ambient Dust Canvas */}
      <AtlasConstellationBg />

      {/* Quiet Top-Right Utility Controls */}
      <div className="fixed top-4 right-4 sm:top-5 sm:right-6 z-30 flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          className="h-8 w-8 rounded-xl bg-card border-border/80 text-muted-foreground hover:text-foreground shadow-sm"
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle theme"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </Button>
        <DocsGuideButton />
        <PwaInstallButton />
      </div>

      {/* Centered Solid Card */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-[392px] space-y-5 atlas-fade-up">
          <div className="overflow-hidden rounded-2xl border border-border/85 bg-card shadow-[0_1px_2px_rgba(0,0,0,0.05),0_20px_50px_-18px_rgba(0,0,0,0.18)] dark:shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_24px_64px_-16px_rgba(0,0,0,0.72)]">
            {/* Subtle hairline accent top accent */}
            <div
              className="h-[2.5px] w-full"
              style={{
                background:
                  'linear-gradient(90deg, hsl(var(--primary) / 0.25), hsl(var(--primary)), hsl(var(--primary) / 0.25))',
              }}
            />

            <div className="p-7 sm:p-9 space-y-6">
              {/* Clean Centered Identity */}
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="rounded-2xl border border-border/70 bg-background p-1.5 shadow-sm">
                  <AtlasLogo size="lg" />
                </div>
                <div className="space-y-1">
                  <h1 className="font-display text-[23px] font-semibold tracking-[-0.025em] text-foreground">
                    {needsSetup ? 'Initialize Atlas' : 'Sign in to Atlas'}
                  </h1>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    {needsSetup
                      ? 'Create your Super Admin account to get started.'
                      : 'Enter your credentials to access your workspace.'}
                  </p>
                </div>
                {needsSetup && (
                  <Badge
                    variant="secondary"
                    className="gap-1.5 text-[11px] bg-primary/10 text-primary border border-primary/20 font-normal"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin role: <span className="font-mono font-semibold">{superRole}</span>
                  </Badge>
                )}
              </div>

              {isLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="username" className="text-xs font-medium text-foreground/90">
                      {needsSetup ? 'Admin username' : 'Username or email'}
                    </Label>
                    <Input
                      id="username"
                      autoComplete="username"
                      autoFocus
                      placeholder={needsSetup ? 'sagar' : 'Enter your username'}
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      className="h-10 rounded-xl bg-background border-border/90 text-sm shadow-none transition-colors hover:border-foreground/25 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
                      required
                    />
                  </div>

                  {needsSetup && (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="displayName" className="text-xs font-medium text-foreground/90">
                          Display name
                        </Label>
                        <Input
                          id="displayName"
                          placeholder="Sagar"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          className="h-10 rounded-xl bg-background border-border/90 text-sm shadow-none transition-colors hover:border-foreground/25 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="email" className="text-xs font-medium text-foreground/90">
                          Email <span className="text-muted-foreground font-normal">(optional)</span>
                        </Label>
                        <Input
                          id="email"
                          type="email"
                          placeholder="sagar@company.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="h-10 rounded-xl bg-background border-border/90 text-sm shadow-none transition-colors hover:border-foreground/25 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
                        />
                      </div>
                    </>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="password" className="text-xs font-medium text-foreground/90">
                      Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={needsSetup ? 'new-password' : 'current-password'}
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        className="h-10 rounded-xl bg-background border-border/90 pr-10 text-sm shadow-none transition-colors hover:border-foreground/25 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="mt-1 h-10 w-full rounded-xl text-sm font-medium shadow-sm transition-all hover:brightness-105 active:scale-[0.99]"
                    disabled={isBusy}
                  >
                    {isBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {needsSetup ? 'Create Admin Account' : 'Continue'}
                  </Button>
                </form>
              )}
            </div>
          </div>

          {/* Quiet trust caption floating beneath the card */}
          <p className="flex items-center justify-center gap-1.5 text-[11.5px] text-muted-foreground/75">
            <Lock className="h-3 w-3 opacity-75" />
            <span>Private local workspace · Role-isolated knowledge spaces</span>
          </p>
        </div>
      </main>
    </div>
  );
}
