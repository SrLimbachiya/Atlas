/** Atlas Visual Personalization Engine — Surfaces, Accents, Typography, Layout & Effects */

import type { Theme } from './types';

export type AccentId =
  | 'cobalt'
  | 'violet'
  | 'emerald'
  | 'cyan'
  | 'amber'
  | 'rose'
  | 'indigo'
  | 'monochrome';

export type SurfaceId = 'obsidian' | 'midnight' | 'slate' | 'stone' | 'forest';

export type FontPresetId = 'modern' | 'geometric' | 'system' | 'editorial' | 'mono';

export type FontSizeId = 'sm' | 'md' | 'lg' | 'xl';

export type RadiusId = 'sharp' | 'subtle' | 'rounded' | 'pill';

export type SidebarStyleId = 'full' | 'rail' | 'floating';

export type NavStyleId = 'card' | 'pill' | 'bar' | 'solid';

export type TabStyleId = 'segmented' | 'underline' | 'pills';

export type DensityId = 'compact' | 'comfortable' | 'spacious';

export type ChatWidthId = 'focused' | 'standard' | 'wide' | 'full';

export interface AppearanceSettings {
  accent: AccentId;
  surface: SurfaceId;
  fontPreset: FontPresetId;
  fontSize: FontSizeId;
  radius: RadiusId;
  sidebarStyle: SidebarStyleId;
  navStyle: NavStyleId;
  tabStyle: TabStyleId;
  density: DensityId;
  chatWidth: ChatWidthId;
  ambientGlow: boolean;
  glassBlur: boolean;
  animations: boolean;
  showStarterCards: boolean;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  accent: 'cobalt',
  surface: 'obsidian',
  fontPreset: 'modern',
  fontSize: 'md',
  radius: 'rounded',
  sidebarStyle: 'rail',
  navStyle: 'card',
  tabStyle: 'segmented',
  density: 'comfortable',
  chatWidth: 'standard',
  ambientGlow: true,
  glassBlur: true,
  animations: true,
  showStarterCards: true,
};

export interface AccentOption {
  id: AccentId;
  label: string;
  swatchLight: string;
  swatchDark: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  { id: 'cobalt', label: 'Atlas Cobalt', swatchLight: '#1D4ED8', swatchDark: '#439BFF' },
  { id: 'violet', label: 'Aurora Violet', swatchLight: '#7C3AED', swatchDark: '#A78BFA' },
  { id: 'emerald', label: 'Jade Emerald', swatchLight: '#059669', swatchDark: '#34D399' },
  { id: 'cyan', label: 'Glacier Cyan', swatchLight: '#0891B2', swatchDark: '#22D3EE' },
  { id: 'indigo', label: 'Deep Indigo', swatchLight: '#4F46E5', swatchDark: '#818CF8' },
  { id: 'amber', label: 'Warm Amber', swatchLight: '#D97706', swatchDark: '#FBBF24' },
  { id: 'rose', label: 'Coral Rose', swatchLight: '#E11D48', swatchDark: '#FB7185' },
  { id: 'monochrome', label: 'Monochrome', swatchLight: '#18181B', swatchDark: '#F4F4F5' },
];

export interface SurfaceOption {
  id: SurfaceId;
  label: string;
  description: string;
  previewDark: [string, string, string];
  previewLight: [string, string, string];
}

export const SURFACE_OPTIONS: SurfaceOption[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Deep navy-black dark · crisp alabaster light',
    previewDark: ['#080C17', '#10172A', '#1B2540'],
    previewLight: ['#F9FAFC', '#FFFFFF', '#E6EAF2'],
  },
  {
    id: 'midnight',
    label: 'OLED Pitch',
    description: 'True pitch-black OLED · pure white light',
    previewDark: ['#040507', '#0C0E12', '#1C1F26'],
    previewLight: ['#FFFFFF', '#FAFAFA', '#E5E7EB'],
  },
  {
    id: 'slate',
    label: 'Cool Slate',
    description: 'Balanced graphite slate · soft mist light',
    previewDark: ['#0F141B', '#18202A', '#263242'],
    previewLight: ['#F4F6F9', '#FFFFFF', '#DCE3EC'],
  },
  {
    id: 'stone',
    label: 'Warm Stone',
    description: 'Warm espresso charcoal · editorial paper light',
    previewDark: ['#141210', '#1E1B18', '#302B26'],
    previewLight: ['#FAF8F5', '#FFFFFF', '#E8E2D9'],
  },
  {
    id: 'forest',
    label: 'Deep Pine',
    description: 'Subtle evergreen obsidian · sage mist light',
    previewDark: ['#081210', '#101E1B', '#1C312C'],
    previewLight: ['#F4F8F6', '#FFFFFF', '#DAE6E0'],
  },
];

export const FONT_PRESET_OPTIONS: Array<{
  id: FontPresetId;
  label: string;
  sample: string;
  description: string;
}> = [
  { id: 'modern', label: 'Modern Sans', sample: 'Inter + Plus Jakarta', description: 'Crisp AI workspace pairing (Default)' },
  { id: 'geometric', label: 'Geometric', sample: 'Plus Jakarta Sans', description: 'Rounded, friendly geometric headings & body' },
  { id: 'system', label: 'System Native', sample: 'SF Pro / Segoe UI', description: 'Native OS font stack with zero font download' },
  { id: 'editorial', label: 'Editorial Serif', sample: 'Newsreader + Inter', description: 'Refined serif headlines with crisp sans body' },
  { id: 'mono', label: 'Developer Mono', sample: 'JetBrains Mono', description: 'Technical monospace aesthetic everywhere' },
];

export const RADIUS_VALUES: Record<RadiusId, string> = {
  sharp: '0.25rem',
  subtle: '0.5rem',
  rounded: '0.75rem',
  pill: '1.125rem',
};

export const FONT_SIZE_VALUES: Record<FontSizeId, string> = {
  sm: '14.5px',
  md: '16px',
  lg: '17px',
  xl: '18px',
};

export const CHAT_WIDTH_CLASSES: Record<ChatWidthId, string> = {
  focused: 'max-w-2xl',
  standard: 'max-w-3xl',
  wide: 'max-w-5xl',
  full: 'max-w-none',
};

export interface CuratedThemePreset {
  id: string;
  name: string;
  subtitle: string;
  theme: Theme;
  swatches: [string, string, string];
  appearance: Partial<AppearanceSettings>;
}

export const CURATED_THEME_PRESETS: CuratedThemePreset[] = [
  {
    id: 'atlas-default',
    name: 'Atlas Observatory',
    subtitle: 'Obsidian · Cobalt · Modern Sans',
    theme: 'dark',
    swatches: ['#080C17', '#10172A', '#439BFF'],
    appearance: { ...DEFAULT_APPEARANCE },
  },
  {
    id: 'oled-minimal',
    name: 'OLED Monochrome',
    subtitle: 'Pitch Black · Crisp White · Sharp',
    theme: 'dark',
    swatches: ['#040507', '#0C0E12', '#F4F4F5'],
    appearance: {
      surface: 'midnight',
      accent: 'monochrome',
      fontPreset: 'modern',
      radius: 'sharp',
      navStyle: 'bar',
      tabStyle: 'underline',
      ambientGlow: false,
    },
  },
  {
    id: 'aurora-violet',
    name: 'Aurora Violet',
    subtitle: 'Obsidian · Violet · Soft Pills',
    theme: 'dark',
    swatches: ['#080C17', '#17132B', '#A78BFA'],
    appearance: {
      surface: 'obsidian',
      accent: 'violet',
      fontPreset: 'geometric',
      radius: 'pill',
      navStyle: 'pill',
      tabStyle: 'pills',
      ambientGlow: true,
    },
  },
  {
    id: 'warm-paper',
    name: 'Warm Editorial',
    subtitle: 'Paper Light · Amber · Serif Headings',
    theme: 'light',
    swatches: ['#FAF8F5', '#FFFFFF', '#D97706'],
    appearance: {
      surface: 'stone',
      accent: 'amber',
      fontPreset: 'editorial',
      radius: 'rounded',
      navStyle: 'card',
      tabStyle: 'underline',
      ambientGlow: true,
    },
  },
  {
    id: 'terminal-pro',
    name: 'Terminal Pine',
    subtitle: 'Deep Pine · Emerald · Mono · Compact Rail',
    theme: 'dark',
    swatches: ['#081210', '#101E1B', '#34D399'],
    appearance: {
      surface: 'forest',
      accent: 'emerald',
      fontPreset: 'mono',
      radius: 'subtle',
      sidebarStyle: 'rail',
      navStyle: 'bar',
      tabStyle: 'segmented',
      density: 'compact',
    },
  },
];

export function applyAppearanceToDocument(theme: Theme, appearance: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldDark);

  root.dataset.surface = appearance.surface || 'obsidian';
  root.dataset.accent = appearance.accent || 'cobalt';
  root.dataset.font = appearance.fontPreset || 'modern';
  root.dataset.tabStyle = appearance.tabStyle || 'segmented';
  root.dataset.density = appearance.density || 'comfortable';
  root.dataset.glow = appearance.ambientGlow ? 'on' : 'off';
  root.dataset.glass = appearance.glassBlur ? 'on' : 'off';
  root.dataset.motion = appearance.animations ? 'on' : 'off';

  root.style.setProperty('--radius', RADIUS_VALUES[appearance.radius] || '0.75rem');
  root.style.setProperty('--atlas-font-size', FONT_SIZE_VALUES[appearance.fontSize] || '15px');
}
