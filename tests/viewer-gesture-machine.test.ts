import { describe, expect, it } from 'vitest';
import {
  createInitialViewerState,
  isInColorOsEdgeGuard,
  transitionViewerGesture,
} from '../src/state/viewer-gesture-machine';

describe('Viewer Gesture Machine (Feel A + ColorOS 17 adaptation)', () => {
  it('ignores horizontal swipe gestures originating within 28px of left or right edges for ColorOS back gesture', () => {
    expect(isInColorOsEdgeGuard(16, 424)).toBe(true);
    expect(isInColorOsEdgeGuard(405, 424)).toBe(true);
    expect(isInColorOsEdgeGuard(120, 424)).toBe(false);

    const s0 = createInitialViewerState();
    const resLeft = transitionViewerGesture(s0, {
      type: 'SWIPE_END',
      startX: 12,
      deltaX: -120,
      viewportWidth: 424,
    });
    expect(resLeft.sideEffect).toBeUndefined();

    const resRight = transitionViewerGesture(s0, {
      type: 'SWIPE_END',
      startX: 410,
      deltaX: 120,
      viewportWidth: 424,
    });
    expect(resRight.sideEffect).toBeUndefined();
  });

  it('navigates photos on horizontal swipe in Browse1X, but rotates 3D card and snaps at >90 deg in Flip3D', () => {
    const s0 = createInitialViewerState();
    const nav = transitionViewerGesture(s0, {
      type: 'SWIPE_END',
      startX: 200,
      deltaX: -90,
      viewportWidth: 424,
    });
    expect(nav.sideEffect).toBe('NEXT_PHOTO');

    const { state: sFlip } = transitionViewerGesture(s0, { type: 'TOGGLE_3D_MODE' });
    expect(sFlip.mode).toBe('Flip3D');

    const { state: sDragged } = transitionViewerGesture(sFlip, {
      type: 'DRAG_3D_MOVE',
      startX: 200,
      deltaX: 135,
      deltaY: -20,
      viewportWidth: 424,
    });
    expect(sDragged.rotationY).toBeGreaterThan(90);

    const snapped = transitionViewerGesture(sDragged, { type: 'DRAG_3D_END' });
    expect(snapped.state.rotationY).toBe(180);
    expect(snapped.sideEffect).toBe('HAPTIC_FLIP_SNAP');
  });

  it('disables pinch-zoom and double-tap zoom cleanly so viewer stays in Browse1X at 1x scale', () => {
    const s0 = createInitialViewerState();
    const { state: afterPinch } = transitionViewerGesture(s0, { type: 'PINCH_ZOOM', scale: 2.4 });
    expect(afterPinch.mode).toBe('Browse1X');
    expect(afterPinch.zoomScale).toBe(1);

    const { state: afterDoubleTap } = transitionViewerGesture(afterPinch, {
      type: 'DOUBLE_TAP_RESET',
    });
    expect(afterDoubleTap.mode).toBe('Browse1X');
    expect(afterDoubleTap.zoomScale).toBe(1);

    // Swipe and 3D flip remain fully functional
    const swipe = transitionViewerGesture(afterDoubleTap, {
      type: 'SWIPE_END',
      startX: 200,
      deltaX: -150,
      viewportWidth: 424,
    });
    expect(swipe.sideEffect).toBe('NEXT_PHOTO');

    const flip = transitionViewerGesture(afterDoubleTap, { type: 'QUICK_FLIP_180' });
    expect(flip.state.rotationY).toBe(180);
    expect(flip.state.mode).toBe('Flip3D');
  });
});
