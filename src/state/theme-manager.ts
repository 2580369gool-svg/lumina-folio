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

let nativeSyncRafId: number | null = null;
let persistTimerId: ReturnType<typeof setTimeout> | null = null;

function syncNativeSystemBarsAsync(
  effective: 'dark' | 'light',
  onNativeSync?: (effective: 'dark' | 'light') => void
): void {
  const run = () => {
    nativeSyncRafId = null;
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      // Capacitor StatusBar: Style.Light means dark icons on a light background; Style.Dark means light icons on dark background
      void StatusBar.setStyle({ style: effective === 'light' ? Style.Light : Style.Dark }).catch(
        () => undefined
      );
    }
    onNativeSync?.(effective);
  };

  if (typeof requestAnimationFrame === 'function') {
    if (nativeSyncRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(nativeSyncRafId);
    }
    nativeSyncRafId = requestAnimationFrame(run);
  } else {
    run();
  }
}

export function applyThemeToDocument(
  mode: ThemeMode,
  onNativeSync?: (effective: 'dark' | 'light') => void
): 'dark' | 'light' {
  const effective = resolveEffectiveTheme(mode);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = effective;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', effective === 'light' ? '#EEF1F7' : '#06070B');
    }
  }
  syncNativeSystemBarsAsync(effective, onNativeSync);
  return effective;
}

/**
 * Pure GPU 120Hz theme switch:
 * - Flips `data-theme` immediately so text/borders/glass shells snap cleanly without muddy mid-tones
 *   or per-frame backdrop-filter repainting, while the underlying `.ambient-theme-light` GPU layer
 *   fades opacity (0 <-> 1) in 280ms beneath all photos.
 * - Defers Capacitor StatusBar IPC to the next animation frame so tap launch frame never stalls.
 * - Persists settings after the 280ms GPU backdrop fade finishes (debounced across rapid taps).
 */
export function runThemeSwitch(
  nextMode: ThemeMode,
  commitThemeDom: (effective: 'dark' | 'light') => void,
  onNativeSync?: (effective: 'dark' | 'light') => void,
  onAfterPersist?: (effective: 'dark' | 'light') => void
): void {
  if (persistTimerId) {
    clearTimeout(persistTimerId);
    persistTimerId = null;
  }

  const effective = applyThemeToDocument(nextMode, onNativeSync);
  commitThemeDom(effective);

  if (onAfterPersist) {
    persistTimerId = setTimeout(() => {
      persistTimerId = null;
      onAfterPersist(effective);
    }, 300);
  }
}
