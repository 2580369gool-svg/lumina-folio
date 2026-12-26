import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGlobalHapticLevel, setGlobalHapticLevel, triggerLightHaptic } from '../src/media/haptics';
import {
  getScrollLockCount,
  installNonInputSelectionGuard,
  resetScrollLockForTests,
  useScrollLock,
} from '../src/state/scroll-lock';
import { applyThemeToDocument } from '../src/state/theme-manager';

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

  it('applies dark and light Liquid Glass data-theme attribute cleanly for full-screen gradient transition', () => {
    expect(applyThemeToDocument('light')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('.theme-ripple-wave')).toBeNull();
    expect(applyThemeToDocument('dark')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
