/** UI store for managing global UI state & user visual personalization */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  applyAppearanceToDocument,
  DEFAULT_APPEARANCE,
  type AppearanceSettings,
  type CuratedThemePreset,
} from '../lib/appearance';
import type { Page, Theme, Toast } from '../lib/types';
import { generateId } from '../lib/utils';

interface UIState {
  activePage: Page;
  sidebarOpen: boolean;
  sidebarPinned: boolean;
  rightSidebarOpen: boolean;
  theme: Theme;
  appearance: AppearanceSettings;
  toasts: Toast[];
  isOnline: boolean;
  swUpdateAvailable: boolean;

  // Actions
  setActivePage: (page: Page) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebarPinned: () => void;
  setSidebarPinned: (pinned: boolean) => void;
  toggleRightSidebar: () => void;
  setRightSidebarOpen: (open: boolean) => void;
  setTheme: (theme: Theme) => void;
  updateAppearance: (updates: Partial<AppearanceSettings>) => void;
  applyThemePreset: (preset: CuratedThemePreset) => void;
  resetAppearance: () => void;
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
  clearToasts: () => void;
  setOnline: (online: boolean) => void;
  setSWUpdateAvailable: (available: boolean) => void;
}

const getInitialTheme = (): Theme => {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('rag-theme') as Theme | null;
    if (stored) return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'system';
};

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      activePage: 'chat',
      sidebarOpen: false,
      sidebarPinned: false,
      rightSidebarOpen: false,
      theme: getInitialTheme(),
      appearance: { ...DEFAULT_APPEARANCE },
      toasts: [],
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      swUpdateAvailable: false,

      setActivePage: (page) => set({ activePage: page }),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      toggleSidebarPinned: () =>
        set((state) => {
          const nextPinned = !state.sidebarPinned;
          const nextStyle =
            nextPinned
              ? state.appearance.sidebarStyle === 'rail'
                ? 'full'
                : state.appearance.sidebarStyle
              : state.appearance.sidebarStyle === 'floating'
                ? 'floating'
                : 'rail';
          return {
            sidebarPinned: nextPinned,
            appearance: { ...state.appearance, sidebarStyle: nextStyle },
          };
        }),
      setSidebarPinned: (pinned) => set({ sidebarPinned: pinned }),
      toggleRightSidebar: () => set((state) => ({ rightSidebarOpen: !state.rightSidebarOpen })),
      setRightSidebarOpen: (open) => set({ rightSidebarOpen: open }),
      setTheme: (theme) => {
        set({ theme });
        applyAppearanceToDocument(theme, get().appearance);
      },
      updateAppearance: (updates) => {
        const next: AppearanceSettings = { ...get().appearance, ...updates };
        const syncedPinned =
          updates.sidebarStyle === 'rail'
            ? false
            : updates.sidebarStyle === 'full' || updates.sidebarStyle === 'floating'
              ? true
              : get().sidebarPinned;
        set({ appearance: next, sidebarPinned: syncedPinned });
        applyAppearanceToDocument(get().theme, next);
      },
      applyThemePreset: (preset) => {
        const next: AppearanceSettings = { ...get().appearance, ...preset.appearance };
        const syncedPinned = next.sidebarStyle !== 'rail';
        set({ theme: preset.theme, appearance: next, sidebarPinned: syncedPinned });
        applyAppearanceToDocument(preset.theme, next);
      },
      resetAppearance: () => {
        const next = { ...DEFAULT_APPEARANCE };
        set({ theme: 'dark', appearance: next, sidebarPinned: false });
        applyAppearanceToDocument('dark', next);
      },
      addToast: (toast) => {
        const id = generateId();
        const newToast = { ...toast, id, duration: toast.duration ?? 4000 };
        set((state) => ({ toasts: [...state.toasts, newToast] }));
        if (newToast.duration && newToast.duration > 0) {
          setTimeout(() => {
            set((state) => ({
              toasts: state.toasts.filter((t) => t.id !== id),
            }));
          }, newToast.duration);
        }
        return id;
      },
      removeToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
      clearToasts: () => set({ toasts: [] }),
      setOnline: (online) => set({ isOnline: online }),
      setSWUpdateAvailable: (available) => set({ swUpdateAvailable: available }),
    }),
    {
      name: 'atlas-ui-store',
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = (persisted as Partial<UIState>) || {};
        return {
          ...current,
          ...p,
          appearance: { ...DEFAULT_APPEARANCE, ...(p.appearance || {}) },
        };
      },
      partialize: (state) => ({
        theme: state.theme,
        activePage: state.activePage,
        sidebarPinned: state.sidebarPinned,
        appearance: state.appearance,
      }),
    }
  )
);
