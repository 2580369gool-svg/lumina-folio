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
let activeBreatheCancel: (() => void) | null = null;

export function applyThemeToDocument(
  mode: ThemeMode,
  onNativeSync?: (effective: 'dark' | 'light') => void,
  skipNativeSync = false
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
  if (!skipNativeSync) {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      // Capacitor StatusBar: Style.Light means dark icons on a light background; Style.Dark means light icons on dark background
      void StatusBar.setStyle({ style: effective === 'light' ? Style.Light : Style.Dark }).catch(
        () => undefined
      );
    }
    onNativeSync?.(effective);
  }
  return effective;
}

/**
 * Pure GPU 120Hz full-screen breathing crossfade theme transition (opacity only).
 * Inhales a soft full-screen veil, swaps every element in a single synchronized frame at the crest,
 * then exhales smoothly to reveal the unified new theme before persisting settings.
 */
export function runThemeBreatheTransition(
  nextMode: ThemeMode,
  commitThemeDom: (effective: 'dark' | 'light') => void,
  onAfterTransition?: (effective: 'dark' | 'light') => void
): void {
  if (activeBreatheCancel) {
    activeBreatheCancel();
    activeBreatheCancel = null;
  }

  const nextEffective = resolveEffectiveTheme(nextMode);

  if (typeof document === 'undefined' || typeof window === 'undefined' || !document.body) {
    applyThemeToDocument(nextMode);
    commitThemeDom(nextEffective);
    onAfterTransition?.(nextEffective);
    return;
  }

  const currentEffective = document.documentElement.dataset.theme;
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || currentEffective === nextEffective) {
    applyThemeToDocument(nextMode);
    commitThemeDom(nextEffective);
    onAfterTransition?.(nextEffective);
    return;
  }

  const veil = document.createElement('div');
  veil.className = `theme-breathe-veil to-${nextEffective}`;
  veil.setAttribute('aria-hidden', 'true');
  document.body.appendChild(veil);

  let cleaned = false;
  let rafId = 0;
  let swapTimer: ReturnType<typeof setTimeout> | null = null;
  let exhaleTimer: ReturnType<typeof setTimeout> | null = null;
  let doneTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    if (swapTimer) clearTimeout(swapTimer);
    if (exhaleTimer) clearTimeout(exhaleTimer);
    if (doneTimer) clearTimeout(doneTimer);
    veil.remove();
    if (activeBreatheCancel === cancelFn) {
      activeBreatheCancel = null;
    }
  };

  const cancelFn = () => cleanup();
  activeBreatheCancel = cancelFn;

  // Flush initial opacity: 0, then inhale smoothly on GPU compositor thread
  void veil.offsetHeight;
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(() => {
      veil.classList.add('is-inhale');
    });
  } else {
    veil.classList.add('is-inhale');
  }

  // At the breathing crest, flip all theme tokens simultaneously in one synced frame
  swapTimer = setTimeout(() => {
    if (cleaned) return;
    applyThemeToDocument(nextMode, undefined, true);
    commitThemeDom(nextEffective);
  }, 160);

  // Exhale smoothly to unveil the unified new theme
  exhaleTimer = setTimeout(() => {
    if (cleaned) return;
    veil.classList.remove('is-inhale');
    veil.classList.add('is-exhale');
  }, 180);

  // Clean up overlay and persist settings + sync native system bars after exhale settles
  doneTimer = setTimeout(() => {
    cleanup();
    applyThemeToDocument(nextMode);
    onAfterTransition?.(nextEffective);
  }, 425);
}
