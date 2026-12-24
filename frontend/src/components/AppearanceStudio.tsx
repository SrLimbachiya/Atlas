/** Atlas Personalization Studio — Live Themes, Accents, Surfaces, Typography, Navigation, Tabs & Effects */

import {
  Check,
  Layout,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  RotateCcw,
  Sparkles,
  Sun,
  Type,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  ACCENT_OPTIONS,
  CURATED_THEME_PRESETS,
  FONT_PRESET_OPTIONS,
  SURFACE_OPTIONS,
  type ChatWidthId,
  type DensityId,
  type FontSizeId,
  type NavStyleId,
  type RadiusId,
  type SidebarStyleId,
  type TabStyleId,
} from '@/lib/appearance';
import type { Theme } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores';

export function AppearanceStudio() {
  const { theme, setTheme, appearance, updateAppearance, applyThemePreset, resetAppearance } = useUIStore();

  const isDarkPreview =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="space-y-4">
      {/* 1. 1-Click Curated Full Looks + Reset */}
      <Card className="border-primary/20 bg-primary/[0.02]">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-primary" />
                Quick Look Presets
              </CardTitle>
              <CardDescription className="text-xs">
                Apply a complete cohesive theme in one click, or customize every detail below. Changes apply live and save automatically.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={() => {
                resetAppearance();
                toast.success('Reset to Atlas Observatory default');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Default
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {CURATED_THEME_PRESETS.map((preset) => {
              const isSelected =
                theme === preset.theme &&
                appearance.surface === (preset.appearance.surface || appearance.surface) &&
                appearance.accent === (preset.appearance.accent || appearance.accent);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    applyThemePreset(preset);
                    toast.success(`Applied "${preset.name}"`);
                  }}
                  className={cn(
                    'group flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all',
                    isSelected
                      ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                      : 'border-border/75 bg-card hover:border-primary/40 hover:bg-card/80'
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center -space-x-1">
                      {preset.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-4 w-4 rounded-full border border-white/20 shadow-sm"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold leading-tight">{preset.name}</div>
                    <div className="text-[10.5px] text-muted-foreground leading-snug">{preset.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 2. Theme Mode & Surface Palette */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Palette className="h-4 w-4 text-primary" />
            Color Mode &amp; Surface Palette
          </CardTitle>
          <CardDescription className="text-xs">
            Choose light/dark mode, background canvas mood, and your signature accent color.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Light / System / Dark */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Theme Mode</Label>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { value: 'light', label: 'Light', icon: Sun },
                  { value: 'system', label: 'System Auto', icon: Monitor },
                  { value: 'dark', label: 'Dark', icon: Moon },
                ] as const
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTheme(value as Theme)}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-all',
                    theme === value
                      ? 'border-primary bg-primary/10 text-primary shadow-sm'
                      : 'border-border/75 bg-card hover:bg-muted/50 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Surface Palettes */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Surface Canvas</Label>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              {SURFACE_OPTIONS.map((surf) => {
                const swatches = isDarkPreview ? surf.previewDark : surf.previewLight;
                const active = appearance.surface === surf.id;
                return (
                  <button
                    key={surf.id}
                    type="button"
                    onClick={() => updateAppearance({ surface: surf.id })}
                    className={cn(
                      'flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-all',
                      active
                        ? 'border-primary ring-1 ring-primary/30 bg-primary/[0.05]'
                        : 'border-border/75 bg-card hover:border-primary/35'
                    )}
                  >
                    <div
                      className="h-9 w-full rounded-lg border border-border/60 p-1.5 flex items-end gap-1"
                      style={{ backgroundColor: swatches[0] }}
                    >
                      <span className="h-full w-4 rounded-sm" style={{ backgroundColor: swatches[1] }} />
                      <span className="h-3.5 flex-1 rounded-sm" style={{ backgroundColor: swatches[2] }} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{surf.label}</span>
                      {active && <Check className="h-3.5 w-3.5 text-primary" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Colors */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Accent Color</Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ACCENT_OPTIONS.map((acc) => {
                const active = appearance.accent === acc.id;
                const swatch = isDarkPreview ? acc.swatchDark : acc.swatchLight;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => updateAppearance({ accent: acc.id })}
                    className={cn(
                      'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all',
                      active
                        ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary/25'
                        : 'border-border/75 bg-card hover:bg-muted/40 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full shadow-sm ring-2 ring-background"
                      style={{ backgroundColor: swatch }}
                    >
                      {active && (
                        <Check
                          className={cn(
                            'h-3 w-3',
                            acc.id === 'monochrome' && isDarkPreview ? 'text-black' : 'text-white'
                          )}
                        />
                      )}
                    </span>
                    <span className="text-xs font-medium truncate">{acc.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Typography & Shape */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Type className="h-4 w-4 text-primary" />
            Typography &amp; Corner Shape
          </CardTitle>
          <CardDescription className="text-xs">
            Pick your preferred font pairing, reading scale, and UI corner roundness.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Font Pairings */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Font Family</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {FONT_PRESET_OPTIONS.map((fp) => {
                const active = appearance.fontPreset === fp.id;
                return (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => updateAppearance({ fontPreset: fp.id })}
                    className={cn(
                      'flex flex-col gap-1 rounded-xl border p-3 text-left transition-all',
                      active
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/25'
                        : 'border-border/75 bg-card hover:border-primary/35'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold">{fp.label}</span>
                      {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </div>
                    <span className="text-[11px] text-primary/90 font-medium">{fp.sample}</span>
                    <span className="text-[10.5px] text-muted-foreground leading-snug">{fp.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Font Size */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Text Scale</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['sm', 'Compact', '14.5px'],
                    ['md', 'Default', '16px'],
                    ['lg', 'Large', '17px'],
                    ['xl', 'Extra', '18px'],
                  ] as Array<[FontSizeId, string, string]>
                ).map(([id, label, px]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ fontSize: id })}
                    className={cn(
                      'flex flex-col items-center rounded-xl border py-2 px-1 text-xs transition-all',
                      appearance.fontSize === id
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{label}</span>
                    <span className="text-[10px] opacity-70 font-mono">{px}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Corner Radius */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Corner Radius</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['sharp', 'Sharp', 'rounded-sm'],
                    ['subtle', 'Subtle', 'rounded-md'],
                    ['rounded', 'Rounded', 'rounded-xl'],
                    ['pill', 'Soft', 'rounded-2xl'],
                  ] as Array<[RadiusId, string, string]>
                ).map(([id, label, previewCls]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ radius: id })}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-xl border py-2 px-1 text-xs transition-all',
                      appearance.radius === id
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span className={cn('h-4 w-7 border-2 border-current', previewCls)} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4. Navigation, Sidebar & Tabs Style */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <PanelLeft className="h-4 w-4 text-primary" />
            Sidebar, Navigation &amp; Tabs Style
          </CardTitle>
          <CardDescription className="text-xs">
            Customize how the sidebar, active navigation links, and page tab bars look across Atlas.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Sidebar Style */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Desktop Sidebar Layout</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  ['full', 'Pinned Docked', 'Always-open 248px docked sidebar (unpin anytime)'],
                  ['rail', 'Auto-Hide (Hover Peek)', '100% full-width canvas · glides in smoothly from left edge on hover'],
                  ['floating', 'Pinned Floating Card', 'Always-open detached rounded sidebar card'],
                ] as Array<[SidebarStyleId, string, string]>
              ).map(([id, label, desc]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateAppearance({ sidebarStyle: id })}
                  className={cn(
                    'flex flex-col gap-0.5 rounded-xl border p-3 text-left transition-all',
                    appearance.sidebarStyle === id
                      ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/25'
                      : 'border-border/75 bg-card hover:border-primary/35'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{label}</span>
                    {appearance.sidebarStyle === id && <Check className="h-3.5 w-3.5 text-primary" />}
                  </div>
                  <span className="text-[11px] text-muted-foreground">{desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Active Nav Highlight */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Active Sidebar Highlight</Label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['card', 'Elevated Card'],
                    ['pill', 'Tinted Pill'],
                    ['bar', 'Left Accent Bar'],
                    ['solid', 'Solid Accent'],
                  ] as Array<[NavStyleId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ navStyle: id })}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-all',
                      appearance.navStyle === id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{label}</span>
                    {appearance.navStyle === id && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab Bar Style */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Page Tab Bar Style</Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['segmented', 'Segmented'],
                    ['underline', 'Underline'],
                    ['pills', 'Pills'],
                  ] as Array<[TabStyleId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ tabStyle: id })}
                    className={cn(
                      'flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-medium transition-all',
                      appearance.tabStyle === id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Look at the tab bar at the top of this page — it updates live!
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. Workspace Layout & Visual Effects */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Layout className="h-4 w-4 text-primary" />
            Chat Workspace &amp; Visual Effects
          </CardTitle>
          <CardDescription className="text-xs">
            Fine-tune reading width, message density, ambient lighting, and motion.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Chat Width */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Chat Content Width</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['focused', 'Focused'],
                    ['standard', 'Standard'],
                    ['wide', 'Wide'],
                    ['full', 'Full'],
                  ] as Array<[ChatWidthId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ chatWidth: id })}
                    className={cn(
                      'rounded-xl border py-2 px-1 text-xs font-medium transition-all',
                      appearance.chatWidth === id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Density */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Reading Density</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['compact', 'Compact'],
                    ['comfortable', 'Balanced'],
                    ['spacious', 'Spacious'],
                  ] as Array<[DensityId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ density: id })}
                    className={cn(
                      'rounded-xl border py-2 px-1 text-xs font-medium transition-all',
                      appearance.density === id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="divide-y rounded-xl border bg-card px-3.5">
            {(
              [
                [
                  'ambientGlow',
                  'Ambient Hero Glow',
                  'Subtle celestial radial glow behind the Chat greeting & Login screen',
                ],
                [
                  'glassBlur',
                  'Frosted Glass Blur',
                  'Translucent backdrop blur on headers, composer, and mobile navigation',
                ],
                [
                  'animations',
                  'Smooth Motion & Transitions',
                  'Disable for instant zero-animation transitions (reduced motion)',
                ],
                [
                  'showStarterCards',
                  'Empty-Chat Starter Cards',
                  'Show the 2×2 quick-prompt cards on a blank chat screen',
                ],
              ] as const
            ).map(([key, label, desc]) => (
              <div key={key} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <Label className="text-xs font-medium">{label}</Label>
                  <p className="text-[11px] text-muted-foreground">{desc}</p>
                </div>
                <Switch
                  checked={appearance[key]}
                  onCheckedChange={(checked) => updateAppearance({ [key]: checked })}
                />
              </div>
            ))}
          </div>

          {/* Live Mini Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Saved locally to your browser — your personal theme never affects other users.
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              {theme} · {appearance.surface} · {appearance.accent} · {appearance.fontPreset}
            </Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
