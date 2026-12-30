import { create } from 'zustand';
import { type AppSettings, DEFAULT_SETTINGS, createId } from '../types/models';
import { getOrInitSettings, saveSettings } from '../db/database';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppStoreState {
  settings: AppSettings;
  settingsLoaded: boolean;
  toasts: ToastItem[];
  loadSettings: () => Promise<void>;
  updateSettings: (next: AppSettings) => Promise<void>;
  applyTheme: (theme: AppSettings['theme']) => void;
  pushToast: (message: string, type?: ToastItem['type']) => void;
  removeToast: (id: string) => void;
}

function applyThemeToDom(theme: AppSettings['theme']) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  toasts: [],

  loadSettings: async () => {
    const loaded = await getOrInitSettings();
    applyThemeToDom(loaded.theme);
    set({ settings: loaded, settingsLoaded: true });
  },

  updateSettings: async (next: AppSettings) => {
    await saveSettings(next);
    applyThemeToDom(next.theme);
    set({ settings: next });
  },

  applyTheme: (theme) => {
    applyThemeToDom(theme);
  },

  pushToast: (message, type = 'info') => {
    const id = createId('toast');
    set((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
    setTimeout(() => {
      get().removeToast(id);
    }, 3600);
  },

  removeToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
