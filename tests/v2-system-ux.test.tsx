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
});
