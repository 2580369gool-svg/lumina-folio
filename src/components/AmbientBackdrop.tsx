import { memo, useEffect, useLayoutEffect, useRef } from 'react';

interface AmbientBackdropProps {
  palette: [string, string, string];
  intensity?: number;
  local?: boolean;
}

const FADE_DURATION_MS = 350;
const FADE_TRANSITION = `opacity ${FADE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
// Beyond ~63% of cubic-bezier(0.22, 1, 0.36, 1), incoming opacity is already >94%, safe to ping-pong again
const RAPID_REUSE_WINDOW_MS = 220;

function buildAmbientGradient(palette: [string, string, string], intensity: number): string {
  const [a, b, c] = palette;
  const alphaA = Math.round(Math.min(1, 0.34 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');
  const alphaB = Math.round(Math.min(1, 0.26 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');
  const alphaC = Math.round(Math.min(1, 0.18 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');

  return `radial-gradient(circle at 18% 14%, ${a}${alphaA} 0%, transparent 56%), radial-gradient(circle at 84% 82%, ${b}${alphaB} 0%, transparent 58%), radial-gradient(circle at 50% 46%, ${c}${alphaC} 0%, transparent 62%)`;
}

/**
 * Fixed dual-slot (Slot 0 / Slot 1) GPU ping-pong ambient backdrop.
 * - Both slots remain permanently mounted; transitions never swap content back or unmount nodes.
 * - In `local` viewer/slideshow mode each slot carries the opaque theme base (`var(--bg-obsidian)`),
 *   so fading the idle slot 0 -> 1 over the active slot yields exact linear interpolation with zero
 *   alpha doubling or post-fade luminance drop in both dark and light themes.
 * - In global gallery mode slots crossfade (incoming 0 -> 1, outgoing 1 -> 0) so the underlying
 *   `.ambient-theme-dark` / `.ambient-theme-light` 280ms GPU theme-switch breathing remains intact.
 * - Zero `filter: blur` or SVG turbulence so Chromium stays well within GPU tile memory limits.
 */
export const AmbientBackdrop = memo(function AmbientBackdrop({
  palette,
  intensity = 1,
  local = false,
}: AmbientBackdropProps) {
  const key = `${palette[0]}-${palette[1]}-${palette[2]}-${intensity}`;
  const slot0Ref = useRef<HTMLDivElement | null>(null);
  const slot1Ref = useRef<HTMLDivElement | null>(null);

  const initializedRef = useRef(false);
  const prevKeyRef = useRef<string | null>(null);
  const activeSlotRef = useRef<0 | 1>(0);
  const inFlightRef = useRef(false);
  const fadeStartedAtRef = useRef(0);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPending = () => {
    if (raf1Ref.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(raf1Ref.current);
    }
    raf1Ref.current = null;
    if (raf2Ref.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(raf2Ref.current);
    }
    raf2Ref.current = null;
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelPending();
    };
  }, []);

  useLayoutEffect(() => {
    const slot0 = slot0Ref.current;
    const slot1 = slot1Ref.current;
    if (!slot0 || !slot1) return;

    const nextBg = buildAmbientGradient(palette, intensity);

    if (!initializedRef.current) {
      initializedRef.current = true;
      prevKeyRef.current = key;
      activeSlotRef.current = 0;
      inFlightRef.current = false;

      slot0.style.transition = 'none';
      slot0.style.zIndex = '2';
      slot0.style.opacity = '1';
      slot0.style.backgroundImage = nextBg;
      slot0.dataset.ambientKey = key;

      slot1.style.transition = 'none';
      slot1.style.zIndex = '1';
      slot1.style.opacity = '0';
      slot1.style.backgroundImage = 'none';
      slot1.dataset.ambientKey = '';
      return;
    }

    if (prevKeyRef.current === key) return;
    prevKeyRef.current = key;

    const slots: [HTMLDivElement, HTMLDivElement] = [slot0, slot1];
    const hasPendingStart = raf1Ref.current !== null || raf2Ref.current !== null;
    const elapsed = Date.now() - fadeStartedAtRef.current;
    const midRapidFade = inFlightRef.current && (hasPendingStart || elapsed < RAPID_REUSE_WINDOW_MS);

    cancelPending();

    if (midRapidFade) {
      // Rapid consecutive swipe while top slot is still fading in: keep underlying opaque slot
      // anchored at z-index 1 and redirect the top incoming slot directly to the latest palette.
      const activeIdx = activeSlotRef.current;
      const underIdx: 0 | 1 = activeIdx === 0 ? 1 : 0;
      const activeEl = slots[activeIdx];
      const underEl = slots[underIdx];

      activeEl.style.backgroundImage = nextBg;
      activeEl.dataset.ambientKey = key;

      const finishFade = () => {
        raf1Ref.current = null;
        raf2Ref.current = null;
        fadeStartedAtRef.current = Date.now();
        activeEl.style.transition = FADE_TRANSITION;
        activeEl.style.opacity = '1';
        if (!local) {
          underEl.style.transition = FADE_TRANSITION;
          underEl.style.opacity = '0';
        }
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          inFlightRef.current = false;
        }, FADE_DURATION_MS + 20);
      };

      if (hasPendingStart && typeof requestAnimationFrame === 'function') {
        raf1Ref.current = requestAnimationFrame(() => {
          raf1Ref.current = null;
          raf2Ref.current = requestAnimationFrame(finishFade);
        });
      } else {
        finishFade();
      }
      return;
    }

    // Normal ping-pong transition: write new gradient into idle slot on top (z-index 2) and fade 0 -> 1.
    // Once faded to 1, it stays in place permanently until the next swipe covers it with the other slot.
    const prevIdx = activeSlotRef.current;
    const nextIdx: 0 | 1 = prevIdx === 0 ? 1 : 0;
    const prevEl = slots[prevIdx];
    const nextEl = slots[nextIdx];

    prevEl.style.transition = 'none';
    prevEl.style.zIndex = '1';
    prevEl.style.opacity = '1';

    nextEl.style.transition = 'none';
    nextEl.style.zIndex = '2';
    nextEl.style.opacity = '0';
    nextEl.style.backgroundImage = nextBg;
    nextEl.dataset.ambientKey = key;

    activeSlotRef.current = nextIdx;
    inFlightRef.current = true;

    const triggerFade = () => {
      raf1Ref.current = null;
      raf2Ref.current = null;
      fadeStartedAtRef.current = Date.now();
      nextEl.style.transition = FADE_TRANSITION;
      nextEl.style.opacity = '1';
      if (!local) {
        prevEl.style.transition = FADE_TRANSITION;
        prevEl.style.opacity = '0';
      }
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        inFlightRef.current = false;
      }, FADE_DURATION_MS + 20);
    };

    if (typeof requestAnimationFrame === 'function') {
      raf1Ref.current = requestAnimationFrame(() => {
        raf1Ref.current = null;
        raf2Ref.current = requestAnimationFrame(triggerFade);
      });
    } else {
      triggerFade();
    }
    // Intentionally keyed by primitive `key` & `local` so same-value palette array refs never cancel a fade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, local]);

  return (
    <div aria-hidden className={`ambient-root${local ? ' is-local' : ''}`}>
      <div className="ambient-theme-dark" />
      <div className="ambient-theme-light" />
      <div className="ambient-slots-wrap">
        <div ref={slot0Ref} className="ambient-slot" data-ambient-slot="0" />
        <div ref={slot1Ref} className="ambient-slot" data-ambient-slot="1" />
      </div>
    </div>
  );
});
