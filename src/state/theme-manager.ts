import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/library';

export interface ThemeRippleOrigin {
  x: number;
  y: number;
}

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
 * Animates a circular gradient-like theme reveal radiating from the clicked theme toggle button
 * across the entire viewport using the native View Transitions API (GPU clip-path), with graceful
 * instant fallback on environments without startViewTransition.
 */
export function runThemeRippleTransition(
  nextMode: ThemeMode,
  commitDomAndState: () => void,
  origin?: ThemeRippleOrigin
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    commitDomAndState();
    return;
  }

  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };

  if (!origin || reducedMotion || typeof docWithVT.startViewTransition !== 'function') {
    commitDomAndState();
    return;
  }

  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 785;
  const cx = Math.max(0, Math.min(vw, origin.x));
  const cy = Math.max(0, Math.min(vh, origin.y));
  const endRadius = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));

  try {
    const transition = docWithVT.startViewTransition(() => {
      applyThemeToDocument(nextMode);
      commitDomAndState();
    });

    void transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${cx}px ${cy}px)`,
              `circle(${endRadius.toFixed(1)}px at ${cx}px ${cy}px)`,
            ],
          },
          {
            duration: 460,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => undefined);
  } catch {
    commitDomAndState();
  }
}
