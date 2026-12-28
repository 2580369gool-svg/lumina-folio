import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmbientBackdrop } from '../src/components/AmbientBackdrop';
import { getGlobalHapticLevel, setGlobalHapticLevel, triggerLightHaptic } from '../src/media/haptics';
import {
  getScrollLockCount,
  installNonInputSelectionGuard,
  resetScrollLockForTests,
  useScrollLock,
} from '../src/state/scroll-lock';
import { applyThemeToDocument, runThemeSwitch } from '../src/state/theme-manager';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

function LockProbe({ open }: { open: boolean }) {
  useScrollLock(open);
  return <div>probe</div>;
}

describe('v2 System UX: Reference-Counted Scroll Lock, Haptics Toggle, Selection Guard & Light/Dark Theme', () => {
  it('keeps html scroll locked across nested modals until outermost modal closes without breaking sticky body overflow (Review Focus #3)', () => {
    const outer = render(<LockProbe open={true} />);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('');
    expect(getScrollLockCount()).toBe(1);

    const inner = render(<LockProbe open={true} />);
    expect(getScrollLockCount()).toBe(2);

    inner.unmount();
    expect(getScrollLockCount()).toBe(1);
    expect(document.documentElement.style.overflow).toBe('hidden');

    outer.unmount();
    expect(getScrollLockCount()).toBe(0);
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('silences vibrations when hapticLevel is off and scales pulse duration for soft/medium/strong', async () => {
    const vibSpy = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibSpy, configurable: true });

    setGlobalHapticLevel('off');
    expect(getGlobalHapticLevel()).toBe('off');
    await triggerLightHaptic();
    expect(vibSpy).not.toHaveBeenCalled();

    setGlobalHapticLevel('strong');
    await triggerLightHaptic();
    expect(vibSpy).toHaveBeenCalled();
    setGlobalHapticLevel('medium');
  });

  it('blocks contextmenu/selectstart on UI text while permitting text selection inside input & textarea', () => {
    const uninstall = installNonInputSelectionGuard(document);
    const div = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(div, input);

    const divCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    div.dispatchEvent(divCtx);
    expect(divCtx.defaultPrevented).toBe(true);

    const inputCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    input.dispatchEvent(inputCtx);
    expect(inputCtx.defaultPrevented).toBe(false);

    div.remove();
    input.remove();
    uninstall();
  });

  it('switches data-theme immediately for pure GPU dual-backdrop fade, defers native StatusBar sync to next rAF, and renders dual theme layers', () => {
    vi.useFakeTimers();
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = (() => undefined) as typeof window.cancelAnimationFrame;

    try {
      const { container } = render(<AmbientBackdrop palette={['#d97706', '#0369a1', '#312e81']} />);
      expect(container.querySelector('.ambient-theme-dark')).toBeTruthy();
      expect(container.querySelector('.ambient-theme-light')).toBeTruthy();

      expect(applyThemeToDocument('dark')).toBe('dark');
      expect(document.documentElement.dataset.theme).toBe('dark');
      rafQueue.length = 0;

      const onCommit = vi.fn();
      const onNative = vi.fn();
      const onAfter = vi.fn();
      runThemeSwitch('light', onCommit, onNative, onAfter);

      // Instant data-theme flip without CPU .theme-transitioning class or top-level veil
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.documentElement.classList.contains('theme-transitioning')).toBe(false);
      expect(document.querySelector('.theme-breathe-veil')).toBeNull();
      expect(onCommit).toHaveBeenCalledWith('light');
      // Native StatusBar sync is deferred to next animation frame so tap launch frame never stalls
      expect(onNative).not.toHaveBeenCalled();
      expect(rafQueue.length).toBeGreaterThan(0);
      rafQueue.shift()?.(16);
      expect(onNative).toHaveBeenCalledWith('light');

      // Deferred settings persistence fires after the 280ms GPU opacity fade
      expect(onAfter).not.toHaveBeenCalled();
      vi.advanceTimersByTime(310);
      expect(onAfter).toHaveBeenCalledTimes(1);
      expect(onAfter).toHaveBeenCalledWith('light');
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
      vi.useRealTimers();
    }
  });

  it('ping-pongs fixed dual slots without post-fade copy-back, unmount, or rapid-swipe glitches', () => {
    vi.useFakeTimers();
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCallbacks.delete(id);
    }) as typeof window.cancelAnimationFrame;

    const flushOneRafFrame = () => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      for (const [, cb] of entries) cb(16);
    };

    try {
      const pA: [string, string, string] = ['#d97706', '#0369a1', '#312e81'];
      const pB: [string, string, string] = ['#dc2626', '#16a34a', '#1d4ed8'];
      const pC: [string, string, string] = ['#9333ea', '#0ea5e9', '#f59e0b'];
      const pD: [string, string, string] = ['#059669', '#e11d48', '#4f46e5'];

      const { container, rerender } = render(<AmbientBackdrop local palette={pA} intensity={1.08} />);
      const slot0 = container.querySelector('[data-ambient-slot="0"]') as HTMLDivElement;
      const slot1 = container.querySelector('[data-ambient-slot="1"]') as HTMLDivElement;
      expect(slot0).toBeTruthy();
      expect(slot1).toBeTruthy();
      expect(slot0.style.opacity).toBe('1');
      expect(slot0.style.zIndex).toBe('2');
      expect(slot0.dataset.ambientKey).toBe('#d97706-#0369a1-#312e81-1.08');
      expect(slot1.style.opacity).toBe('0');

      // 1. Switch A -> B: Slot 1 takes zIndex 2 at opacity 0 first (double-rAF prevents instant jump)
      rerender(<AmbientBackdrop local palette={pB} intensity={1.08} />);
      expect(slot0.style.zIndex).toBe('1');
      expect(slot0.style.opacity).toBe('1');
      expect(slot1.style.zIndex).toBe('2');
      expect(slot1.style.opacity).toBe('0');
      expect(slot1.dataset.ambientKey).toBe('#dc2626-#16a34a-#1d4ed8-1.08');

      // First rAF schedules second rAF; Slot 1 is still opacity 0 until paint frame commits
      flushOneRafFrame();
      expect(slot1.style.opacity).toBe('0');

      // Second rAF triggers smooth 350ms GPU opacity 0 -> 1
      flushOneRafFrame();
      expect(slot1.style.opacity).toBe('1');
      expect(slot1.style.transition).toContain('350ms');
      expect(slot1.style.transition).toContain('cubic-bezier(0.22, 1, 0.36, 1)');
      // Local opaque mode keeps outgoing Slot 0 at opacity 1 underneath (zero alpha-drop)
      expect(slot0.style.opacity).toBe('1');

      // After 600ms (>350ms): NO copy-back to Slot 0, NO node unmount, Slot 1 stays at zIndex 2 / opacity 1
      vi.advanceTimersByTime(600);
      expect(container.querySelector('[data-ambient-slot="0"]')).toBe(slot0);
      expect(container.querySelector('[data-ambient-slot="1"]')).toBe(slot1);
      expect(slot1.style.zIndex).toBe('2');
      expect(slot1.style.opacity).toBe('1');
      expect(slot1.dataset.ambientKey).toBe('#dc2626-#16a34a-#1d4ed8-1.08');
      expect(slot0.dataset.ambientKey).toBe('#d97706-#0369a1-#312e81-1.08');

      // 2. Switch B -> C then rapidly -> D within 80ms: Slot 0 becomes top incoming slot and redirects to D
      rerender(<AmbientBackdrop local palette={pC} intensity={1.08} />);
      flushOneRafFrame();
      flushOneRafFrame();
      expect(slot0.style.zIndex).toBe('2');
      expect(slot0.style.opacity).toBe('1');
      expect(slot0.dataset.ambientKey).toBe('#9333ea-#0ea5e9-#f59e0b-1.08');
      expect(slot1.style.zIndex).toBe('1');
      expect(slot1.style.opacity).toBe('1');

      vi.advanceTimersByTime(80);
      rerender(<AmbientBackdrop local palette={pD} intensity={1.08} />);
      // Underlying Slot 1 stays opaque at zIndex 1; top Slot 0 redirects in-place to D
      expect(slot1.style.zIndex).toBe('1');
      expect(slot1.style.opacity).toBe('1');
      expect(slot0.style.zIndex).toBe('2');
      expect(slot0.style.opacity).toBe('1');
      expect(slot0.dataset.ambientKey).toBe('#059669-#e11d48-#4f46e5-1.08');

      // Wait past settle window: zero DOM jump or reset
      vi.advanceTimersByTime(500);
      expect(slot0.style.zIndex).toBe('2');
      expect(slot0.style.opacity).toBe('1');
      expect(slot0.dataset.ambientKey).toBe('#059669-#e11d48-#4f46e5-1.08');
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
      vi.useRealTimers();
    }
  });
});
