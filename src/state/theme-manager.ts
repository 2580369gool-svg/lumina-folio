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

let themeTransitionTimer: ReturnType<typeof setTimeout> | null = null;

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
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    // Capacitor StatusBar: Style.Light means dark icons on a light background; Style.Dark means light icons on dark background
    void StatusBar.setStyle({ style: effective === 'light' ? Style.Light : Style.Dark }).catch(
      () => undefined
    );
  }
  onNativeSync?.(effective);
  return effective;
}

/**
 * Underlying backdrop + UI shell breathing theme transition.
 * - Zero top-level full-screen veil, zero opacity/filter change on photos.
 * - Immediately syncs Capacitor StatusBar & native system bars at t=0ms.
 * - Temporarily mounts `.theme-transitioning` on <html> for 450ms (cleared safely on rapid taps)
 *   so 120Hz scrolling and 3D gestures incur zero steady-state transition overhead.
 */
export function runThemeShellTransition(
  nextMode: ThemeMode,
  commitThemeDom: (effective: 'dark' | 'light') => void,
  onNativeSync?: (effective: 'dark' | 'light') => void,
  onAfterTransition?: (effective: 'dark' | 'light') => void
): void {
  if (themeTransitionTimer) {
    clearTimeout(themeTransitionTimer);
    themeTransitionTimer = null;
  }

  const nextEffective = resolveEffectiveTheme(nextMode);

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    applyThemeToDocument(nextMode, onNativeSync);
    commitThemeDom(nextEffective);
    onAfterTransition?.(nextEffective);
    return;
  }

  const root = document.documentElement;
  const currentEffective = root.dataset.theme;
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || currentEffective === nextEffective) {
    root.classList.remove('theme-transitioning');
    applyThemeToDocument(nextMode, onNativeSync);
    commitThemeDom(nextEffective);
    onAfterTransition?.(nextEffective);
    return;
  }

  // Mount transitioning class first, then flip data-theme & sync native status bar immediately
  root.classList.add('theme-transitioning');
  applyThemeToDocument(nextMode, onNativeSync);
  commitThemeDom(nextEffective);

  themeTransitionTimer = setTimeout(() => {
    themeTransitionTimer = null;
    root.classList.remove('theme-transitioning');
    onAfterTransition?.(nextEffective);
  }, 450);
}
