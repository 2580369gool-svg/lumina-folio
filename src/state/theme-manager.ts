import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/library';

export interface ThemeRippleOrigin {
  x: number;
  y: number;
}

let activeRippleCancel: (() => void) | null = null;

export function resolveEffectiveTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function applyThemeToDocument(
  mode: ThemeMode,
  onNativeSync?: (effective: 'dark' | 'light') => void,
  skipNativeSync = false
): 'dark' | 'light' {
  const effective = resolveEffectiveTheme(mode);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = effective;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', effective === 'light' ? '#EEF1F7' : '#06070B');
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

export function extractRippleOriginFromEvent(
  event?: { currentTarget?: EventTarget | null; clientX?: number; clientY?: number }
): ThemeRippleOrigin | undefined {
  if (!event) return undefined;
  const el = event.currentTarget as HTMLElement | null | undefined;
  if (el && typeof el.getBoundingClientRect === 'function') {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
    return { x: event.clientX, y: event.clientY };
  }
  return undefined;
}

/**
 * Pure GPU 120Hz radial gradient wave theme transition (transform: scale3d + opacity only).
 * Avoids Chromium Android WebView's expensive startViewTransition full-screen readback and
 * per-frame clip-path rasterization while delivering a silky gradient sweep from the toggle button.
 */
export function runThemeRippleTransition(
  nextMode: ThemeMode,
  commitThemeDom: (effective: 'dark' | 'light') => void,
  origin?: ThemeRippleOrigin,
  onAfterTransition?: (effective: 'dark' | 'light') => void
): void {
  if (activeRippleCancel) {
    activeRippleCancel();
    activeRippleCancel = null;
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

  if (!origin || reducedMotion || currentEffective === nextEffective) {
    applyThemeToDocument(nextMode);
    commitThemeDom(nextEffective);
    onAfterTransition?.(nextEffective);
    return;
  }

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 785;
  const cx = Math.max(0, Math.min(vw, origin.x));
  const cy = Math.max(0, Math.min(vh, origin.y));
  const endRadius = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));
  // 2.3x diameter ensures the opaque inner 72% gradient core covers the farthest screen corner
  const diameter = Math.ceil(endRadius * 2.35);

  const wave = document.createElement('div');
  wave.className = `theme-ripple-wave is-${nextEffective}`;
  wave.setAttribute('aria-hidden', 'true');
  wave.style.left = `${cx}px`;
  wave.style.top = `${cy}px`;
  wave.style.width = `${diameter}px`;
  wave.style.height = `${diameter}px`;
  document.body.appendChild(wave);

  let cleaned = false;
  let rafId = 0;
  let swapTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let doneTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = (forceCommit: boolean) => {
    if (cleaned) return;
    cleaned = true;
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    if (swapTimer) clearTimeout(swapTimer);
    if (fadeTimer) clearTimeout(fadeTimer);
    if (doneTimer) clearTimeout(doneTimer);
    wave.remove();
    if (activeRippleCancel === cancelFn) {
      activeRippleCancel = null;
    }
    if (forceCommit) {
      applyThemeToDocument(nextMode);
      commitThemeDom(nextEffective);
      onAfterTransition?.(nextEffective);
    }
  };

  const cancelFn = () => cleanup(false);
  activeRippleCancel = cancelFn;

  // Force style flush for initial scale(0.01), then promote purely on GPU compositor thread
  void wave.offsetWidth;
  rafId = requestAnimationFrame(() => {
    wave.classList.add('is-expanding');
  });

  // Switch theme instantaneously while the opaque center of the wave covers the viewport
  swapTimer = setTimeout(() => {
    if (cleaned) return;
    applyThemeToDocument(nextMode, undefined, true);
    commitThemeDom(nextEffective);
  }, 210);

  // Fade the wave smoothly via GPU opacity to reveal the freshly themed UI
  fadeTimer = setTimeout(() => {
    if (cleaned) return;
    wave.classList.add('is-fading');
  }, 255);

  // Remove overlay and run deferred disk persistence + native status bar sync after animation settles
  doneTimer = setTimeout(() => {
    cleanup(false);
    applyThemeToDocument(nextMode);
    onAfterTransition?.(nextEffective);
  }, 445);
}
