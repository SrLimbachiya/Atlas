/** Atlas Personalization Studio — Live Themes, Accents, Surfaces, Typography, Navigation, Tabs & Effects */

import { useState } from 'react';
import {
  Bell,
  Check,
  Download,
  Layout,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  Pipette,
  RotateCcw,
  Sparkles,
  Sun,
  Type,
  Upload,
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
  type BubbleStyleId,
  type CardStyleId,
  type ChatBackdropId,
  type ChatWidthId,
  type DensityId,
  type FontSizeId,
  type NavStyleId,
  type RadiusId,
  type SidebarStyleId,
  type TabStyleId,
  type ToastPositionId,
} from '@/lib/appearance';
import type { Theme } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores';

export function AppearanceStudio() {
  const { theme, setTheme, appearance, updateAppearance, applyThemePreset, resetAppearance } = useUIStore();
  const [hexDraft, setHexDraft] = useState(appearance.customAccentHex || '#2563EB');

  const isDarkPreview =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleExportTheme = async () => {
    const payload = JSON.stringify({ theme, appearance }, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      toast.success('Theme JSON copied to clipboard', {
        description: 'Share or save this snippet to restore your exact look anytime.',
      });
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleImportTheme = () => {
    const raw = window.prompt('Paste an exported Atlas Theme JSON:');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.theme && ['light', 'dark', 'system'].includes(parsed.theme)) {
        setTheme(parsed.theme);
      }
      if (parsed.appearance && typeof parsed.appearance === 'object') {
        updateAppearance(parsed.appearance);
        if (parsed.appearance.customAccentHex) {
          setHexDraft(parsed.appearance.customAccentHex);
        }
      }
      toast.success('Imported custom theme');
    } catch {
      toast.error('Invalid theme JSON', { description: 'Make sure you pasted a valid exported JSON object.' });
    }
  };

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
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={handleExportTheme}
                title="Copy current theme JSON"
              >
                <Download className="h-3.5 w-3.5" />
                Export
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={handleImportTheme}
                title="Import theme JSON"
              >
                <Upload className="h-3.5 w-3.5" />
                Import
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={() => {
                  resetAppearance();
                  setHexDraft('#2563EB');
                  toast.success('Reset to Atlas Observatory default');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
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

          {/* Accent Colors + Custom Hex Picker */}
          <div className="space-y-2.5">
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

            {/* Custom Brand Hex Picker */}
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-all',
                appearance.accent === 'custom'
                  ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/25'
                  : 'border-border/75 bg-card'
              )}
            >
              <div className="flex items-center gap-2.5">
                <Pipette className="h-4 w-4 text-primary shrink-0" />
                <div>
                  <div className="text-xs font-semibold">Custom Brand Accent</div>
                  <div className="text-[11px] text-muted-foreground">
                    Pick any hex color — contrast &amp; selection shades adapt automatically.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="relative flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border shadow-sm">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(hexDraft) ? hexDraft : '#2563EB'}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setHexDraft(val);
                      updateAppearance({ accent: 'custom', customAccentHex: val });
                    }}
                    className="absolute inset-0 h-12 w-12 -translate-x-2 -translate-y-2 cursor-pointer opacity-0"
                    aria-label="Choose custom accent color"
                  />
                  <span
                    className="h-full w-full"
                    style={{
                      backgroundColor: /^#[0-9a-fA-F]{6}$/.test(hexDraft) ? hexDraft : '#2563EB',
                    }}
                  />
                </label>
                <input
                  type="text"
                  value={hexDraft}
                  maxLength={7}
                  onChange={(e) => {
                    const raw = e.target.value.toUpperCase();
                    setHexDraft(raw);
                    if (/^#[0-9A-F]{6}$/.test(raw)) {
                      updateAppearance({ accent: 'custom', customAccentHex: raw });
                    }
                  }}
                  placeholder="#2563EB"
                  className="h-8 w-24 rounded-lg border border-border bg-background px-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <Button
                  type="button"
                  size="sm"
                  variant={appearance.accent === 'custom' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => {
                    if (/^#[0-9A-F]{6}$/i.test(hexDraft)) {
                      updateAppearance({ accent: 'custom', customAccentHex: hexDraft.toUpperCase() });
                    }
                  }}
                >
                  {appearance.accent === 'custom' ? 'Active' : 'Use'}
                </Button>
              </div>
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

      {/* 5. Chat Style, Canvas Backdrop & Card Surface */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-primary" />
            Chat Bubbles, Canvas &amp; Card Surfaces
          </CardTitle>
          <CardDescription className="text-xs">
            Tailor how chat messages, workspace backgrounds, and cards feel.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Chat Bubble Style */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Chat Message Style</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  ['filled', 'Solid Accent', 'Bold accent user bubble + bordered assistant card'],
                  ['tinted', 'Soft Tinted', 'Translucent accent user bubble, calm contrast'],
                  ['minimal', 'Clean Editorial', 'Borderless prose replies + sleek muted prompt'],
                  ['outlined', 'Crisp Hairline', 'Precision outlined bubbles with accent edge'],
                ] as Array<[BubbleStyleId, string, string]>
              ).map(([id, label, desc]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateAppearance({ bubbleStyle: id })}
                  className={cn(
                    'flex flex-col gap-1 rounded-xl border p-3 text-left transition-all',
                    appearance.bubbleStyle === id
                      ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/25'
                      : 'border-border/75 bg-card hover:border-primary/35'
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold">{label}</span>
                    {appearance.bubbleStyle === id && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                  </div>
                  <span className="text-[10.5px] text-muted-foreground leading-snug">{desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Chat Canvas Backdrop */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Chat Canvas Pattern</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['clean', 'Clean Solid'],
                    ['dots', 'Dot Matrix'],
                    ['contours', 'Topographic'],
                    ['aurora', 'Soft Wash'],
                  ] as Array<[ChatBackdropId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ chatBackdrop: id })}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-all',
                      appearance.chatBackdrop === id
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{label}</span>
                    {appearance.chatBackdrop === id && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Card Surface Finish */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground uppercase tracking-wider">Card Surface Finish</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['bordered', 'Bordered'],
                    ['elevated', 'Elevated'],
                    ['flat', 'Minimal Flat'],
                  ] as Array<[CardStyleId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateAppearance({ cardStyle: id })}
                    className={cn(
                      'rounded-xl border py-2 px-2 text-xs font-medium transition-all',
                      appearance.cardStyle === id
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
        </CardContent>
      </Card>

      {/* 6. Workspace Layout, Notifications & Visual Effects */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <Layout className="h-4 w-4 text-primary" />
                Workspace Layout, Toasts &amp; Visual Effects
              </CardTitle>
              <CardDescription className="text-xs">
                Fine-tune reading width, density, notification placement, contrast, and motion.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={() =>
                toast.success('Toast preview', {
                  description: `Showing at "${appearance.toastPosition}" position using your active accent.`,
                })
              }
            >
              <Bell className="h-3.5 w-3.5 text-primary" />
              Preview Toast
            </Button>
          </div>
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

          {/* Toast Placement */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Notification Toast Placement</Label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(
                [
                  ['auto', 'Smart Auto'],
                  ['bottom-right', 'Bottom Right'],
                  ['top-right', 'Top Right'],
                  ['bottom-center', 'Bottom Center'],
                  ['top-center', 'Top Center'],
                ] as Array<[ToastPositionId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateAppearance({ toastPosition: id })}
                  className={cn(
                    'rounded-xl border py-2 px-2 text-xs font-medium transition-all',
                    appearance.toastPosition === id
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border/75 bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y rounded-xl border bg-card px-3.5">
            {(
              [
                [
                  'highContrast',
                  'High-Contrast Borders & Text',
                  'Strengthen borders and secondary text contrast for crisp readability',
                ],
                [
                  'ambientGlow',
                  'Ambient Hero Glow',
                  'Subtle radial glow behind the Chat greeting & Login screen',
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
              {theme} · {appearance.surface} · {appearance.accent === 'custom' ? appearance.customAccentHex : appearance.accent} · {appearance.bubbleStyle}
            </Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
