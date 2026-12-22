import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { HapticLevel } from '../types/library';

let currentHapticLevel: HapticLevel = 'medium';

export function setGlobalHapticLevel(level: HapticLevel): void {
  currentHapticLevel = level;
}

export function getGlobalHapticLevel(): HapticLevel {
  return currentHapticLevel;
}

function webVibrate(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(pattern);
  }
}

export async function triggerLightHaptic(): Promise<void> {
  if (currentHapticLevel === 'off') return;
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      const style =
        currentHapticLevel === 'strong'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
      await Haptics.impact({ style });
    } else {
      const ms = currentHapticLevel === 'soft' ? 6 : currentHapticLevel === 'strong' ? 18 : 10;
      webVibrate(ms);
    }
  } catch {
    // Ignore on unsupported environments
  }
}

export async function triggerFlipSnapHaptic(): Promise<void> {
  if (currentHapticLevel === 'off') return;
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      const style =
        currentHapticLevel === 'soft'
          ? ImpactStyle.Light
          : currentHapticLevel === 'strong'
            ? ImpactStyle.Heavy
            : ImpactStyle.Medium;
      await Haptics.impact({ style });
    } else {
      const ms = currentHapticLevel === 'soft' ? 10 : currentHapticLevel === 'strong' ? 28 : 16;
      webVibrate(ms);
    }
  } catch {
    // Ignore
  }
}

export async function triggerLivePhotoHaptic(): Promise<void> {
  if (currentHapticLevel === 'off') return;
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      await Haptics.impact({
        style: currentHapticLevel === 'strong' ? ImpactStyle.Heavy : ImpactStyle.Medium,
      });
    } else {
      webVibrate(currentHapticLevel === 'soft' ? 12 : 20);
    }
  } catch {
    // Ignore
  }
}

export async function triggerCelebrationHaptic(): Promise<void> {
  if (currentHapticLevel === 'off') return;
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      if (currentHapticLevel === 'soft') {
        await Haptics.impact({ style: ImpactStyle.Light });
      } else {
        await Haptics.notification({ type: NotificationType.Success });
      }
    } else {
      const pattern =
        currentHapticLevel === 'soft'
          ? [10, 30, 12]
          : currentHapticLevel === 'strong'
            ? [26, 36, 34]
            : [18, 40, 24];
      webVibrate(pattern);
    }
  } catch {
    // Ignore
  }
}
