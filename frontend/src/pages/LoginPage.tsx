/** Login & First-Run Super Admin ('sagar') Setup Screen */

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, ShieldCheck } from 'lucide-react';
import { AtlasLogo } from '@/components/AtlasLogo';
import { DocsGuideButton } from '@/components/DocsGuideButton';
import { PwaInstallButton } from '@/components/PwaInstallControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthLogin, useAuthSetup, useAuthStatus } from '@/lib/api';

export function LoginPage() {
  const { data: status, isLoading } = useAuthStatus();
  const setupMutation = useAuthSetup();
  const loginMutation = useAuthLogin();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const needsSetup = status?.needsSetup ?? false;
  const superRole = status?.superAdminRole || 'sagar';
  const isBusy = setupMutation.isPending || loginMutation.isPending;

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
    <div className="relative flex min-h-[100dvh] items-center justify-center bg-background atlas-hero-bg atlas-dot-grid p-4">
      <div className="fixed top-4 right-4 z-40 flex items-center gap-1.5">
        <DocsGuideButton />
        <PwaInstallButton />
      </div>
      <Card className="w-full max-w-[390px] rounded-2xl border-border/80 bg-card/95 backdrop-blur-md shadow-xl shadow-slate-900/[0.06] dark:shadow-black/40 atlas-fade-up">
        <CardHeader className="space-y-3.5 pb-4 text-center">
          <div className="mx-auto rounded-2xl p-1.5 bg-primary/5 ring-1 ring-primary/15">
            <AtlasLogo size="lg" />
          </div>
          <div className="space-y-1">
            <CardTitle className="font-serif text-3xl font-normal tracking-tight">
              {needsSetup ? 'Initialize Atlas' : 'Welcome to Atlas'}
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              {needsSetup
                ? 'Create your local Super Admin account to manage roles, spaces, and knowledge.'
                : 'Private Multimodal Knowledge Base & AI Workspace'}
            </CardDescription>
          </div>
          {needsSetup && (
            <div className="flex justify-center">
              <Badge variant="secondary" className="gap-1.5 text-xs bg-primary/10 text-primary border-0">
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin role: <span className="font-mono font-semibold">{superRole}</span>
              </Badge>
            </div>
          )}
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="username" className="text-xs">
                  {needsSetup ? 'Admin Username' : 'Username or Email'}
                </Label>
                <Input
                  id="username"
                  autoComplete="username"
                  placeholder={needsSetup ? 'sagar' : 'Enter username'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              {needsSetup && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="displayName" className="text-xs">
                      Display Name
                    </Label>
                    <Input
                      id="displayName"
                      placeholder="Sagar"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="email" className="text-xs">
                      Email (optional)
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="sagar@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-xs">
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <Button type="submit" className="w-full" disabled={isBusy}>
                {isBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {needsSetup ? 'Create Admin Account' : 'Sign In'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
