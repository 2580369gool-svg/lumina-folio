import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/library';

export function resolveEffectiveTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

let themeSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function applyThemeToDocument(
  mode: ThemeMode,
  onNativeSync?: (effective: 'dark' | 'light') => void
): 'dark' | 'light' {
  const effective = resolveEffectiveTheme(mode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const changed = Boolean(root.dataset.theme && root.dataset.theme !== effective);
    if (changed) {
      if (themeSyncTimer) clearTimeout(themeSyncTimer);
      root.classList.add('theme-syncing');
    }
    root.dataset.theme = effective;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', effective === 'light' ? '#EEF1F7' : '#06070B');
    }
    if (changed) {
      void root.offsetHeight;
      themeSyncTimer = setTimeout(() => {
        themeSyncTimer = null;
        root.classList.remove('theme-syncing');
      }, 34);
    }
  }
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    // Capacitor StatusBar: Style.Light means dark icons on a light background; Style.Dark means light icons on dark background
    void StatusBar.setStyle({ style: effective === 'light' ? Style.Light : Style.Dark }).catch(
      () => undefined
    );
  }
  onNativeSync?.(effective);
  return effective;
}
