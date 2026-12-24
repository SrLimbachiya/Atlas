/** UI store for managing global UI state */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Page, Theme, Toast } from '../lib/types';
import { generateId } from '../lib/utils';

interface UIState {
  activePage: Page;
  sidebarOpen: boolean;
  rightSidebarOpen: boolean;
  theme: Theme;
  toasts: Toast[];
  isOnline: boolean;
  swUpdateAvailable: boolean;

  // Actions
  setActivePage: (page: Page) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleRightSidebar: () => void;
  setRightSidebarOpen: (open: boolean) => void;
  setTheme: (theme: Theme) => void;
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
    (set) => ({
      activePage: 'chat',
      sidebarOpen: false,
      rightSidebarOpen: false,
      theme: getInitialTheme(),
      toasts: [],
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      swUpdateAvailable: false,

      setActivePage: (page) => set({ activePage: page }),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      toggleRightSidebar: () => set((state) => ({ rightSidebarOpen: !state.rightSidebarOpen })),
      setRightSidebarOpen: (open) => set({ rightSidebarOpen: open }),
      setTheme: (theme) => {
        set({ theme });
        // Apply theme to document
        if (typeof document !== 'undefined') {
          const root = document.documentElement;
          if (theme === 'dark') {
            root.classList.add('dark');
          } else if (theme === 'light') {
            root.classList.remove('dark');
          } else {
            if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
              root.classList.add('dark');
            } else {
              root.classList.remove('dark');
            }
          }
        }
      },
      addToast: (toast) => {
        const id = generateId();
        const newToast = { ...toast, id, duration: toast.duration ?? 4000 };
        set((state) => ({ toasts: [...state.toasts, newToast] }));
        // Auto remove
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
      name: 'rag-ui-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        activePage: state.activePage,
      }),
    }
  )
);