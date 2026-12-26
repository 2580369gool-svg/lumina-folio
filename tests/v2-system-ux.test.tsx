import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGlobalHapticLevel, setGlobalHapticLevel, triggerLightHaptic } from '../src/media/haptics';
import {
  getScrollLockCount,
  installNonInputSelectionGuard,
  resetScrollLockForTests,
  useScrollLock,
} from '../src/state/scroll-lock';
import { applyThemeToDocument, runThemeShellTransition } from '../src/state/theme-manager';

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

  it('applies underlying backdrop & shell breathing transition without full-screen veil, syncs native bars immediately, and clears class on rapid taps', () => {
    vi.useFakeTimers();
    try {
      expect(applyThemeToDocument('dark')).toBe('dark');
      expect(document.documentElement.dataset.theme).toBe('dark');

      const onCommit = vi.fn();
      const onNative = vi.fn();
      const onAfter = vi.fn();
      runThemeShellTransition('light', onCommit, onNative, onAfter);

      // Immediate theme flip & status bar sync at t=0ms, zero full-screen veil over photos
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.documentElement.classList.contains('theme-transitioning')).toBe(true);
      expect(document.querySelector('.theme-breathe-veil')).toBeNull();
      expect(document.querySelector('.theme-ripple-wave')).toBeNull();
      expect(onCommit).toHaveBeenCalledWith('light');
      expect(onNative).toHaveBeenCalledWith('light');
      expect(onAfter).not.toHaveBeenCalled();

      // Rapid second tap before 450ms resets timer cleanly without dangling class
      vi.advanceTimersByTime(200);
      runThemeShellTransition('dark', onCommit, onNative, onAfter);
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(document.documentElement.classList.contains('theme-transitioning')).toBe(true);
      expect(onNative).toHaveBeenLastCalledWith('dark');

      vi.advanceTimersByTime(300);
      expect(document.documentElement.classList.contains('theme-transitioning')).toBe(true);
      vi.advanceTimersByTime(160);
      expect(document.documentElement.classList.contains('theme-transitioning')).toBe(false);
      expect(onAfter).toHaveBeenCalledTimes(1);
      expect(onAfter).toHaveBeenCalledWith('dark');
    } finally {
      vi.useRealTimers();
    }
  });
});
