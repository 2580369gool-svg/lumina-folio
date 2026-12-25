import type { ViewerMode } from '../types/library';

export const EDGE_GUARD_PX = 32;
export const ZOOM_LOCK_THRESHOLD = 1.05;
export const MAX_ZOOM_SCALE = 5;
export const FLIP_SNAP_DEG = 55;
export const FLIP_FLICK_VELOCITY = 0.38;
export const SWIPE_PHOTO_THRESHOLD_PX = 56;

export interface HeroOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function shouldCollapseHeroToCard(
  rect: HeroOriginRect | null | undefined,
  viewportW: number,
  viewportH: number
): boolean {
  if (!rect || rect.width <= 12 || rect.height <= 12) return false;
  const bottom = rect.top + rect.height;
  const right = rect.left + rect.width;
  return bottom > 0 && rect.top < viewportH && right > 0 && rect.left < viewportW;
}

export interface ViewerGestureState {
  mode: ViewerMode;
  rotationY: number;
  rotationX: number;
  baseRotationY: number;
  zoomScale: number;
  panX: number;
  panY: number;
  chromeVisible: boolean;
}

export type ViewerSideEffect = 'NEXT_PHOTO' | 'PREV_PHOTO' | 'HAPTIC_FLIP_SNAP';

export type ViewerGestureEvent =
  | { type: 'TAP_STAGE' }
  | { type: 'TOGGLE_3D_MODE' }
  | { type: 'EXIT_3D_MODE' }
  | { type: 'QUICK_FLIP_180' }
  | { type: 'SWIPE_END'; startX: number; deltaX: number; viewportWidth: number; velocityX?: number }
  | { type: 'DRAG_3D_MOVE'; startX: number; deltaX: number; deltaY: number; viewportWidth: number }
  | { type: 'DRAG_3D_END'; velocityX?: number }
  | { type: 'PINCH_ZOOM'; scale: number; panX?: number; panY?: number }
  | { type: 'PAN_ZOOM'; deltaX: number; deltaY: number }
  | { type: 'DOUBLE_TAP_RESET'; focalOffsetX?: number; focalOffsetY?: number }
  | { type: 'PHOTO_CHANGED' };

export function isInColorOsEdgeGuard(clientX: number, viewportWidth: number): boolean {
  if (viewportWidth <= EDGE_GUARD_PX * 2) return false;
  return clientX < EDGE_GUARD_PX || clientX > viewportWidth - EDGE_GUARD_PX;
}

export function createInitialViewerState(): ViewerGestureState {
  return {
    mode: 'Browse1X',
    rotationY: 0,
    rotationX: 0,
    baseRotationY: 0,
    zoomScale: 1,
    panX: 0,
    panY: 0,
    chromeVisible: true,
  };
}

export function isShowingBackFace(rotationY: number): boolean {
  const normalized = ((Math.round(rotationY / 180) % 2) + 2) % 2;
  return normalized === 1;
}

/**
 * Returns the nearest multiple of 360deg (front face) to avoid multi-turn spinback
 * when exiting 3D mode after several rotations.
 */
export function computeNearestFrontRotation(rotationY: number): number {
  if (!Number.isFinite(rotationY)) return 0;
  const snapped = Math.round(rotationY / 360) * 360;
  return snapped === 0 ? 0 : snapped;
}

export interface FocalZoomParams {
  prevScale: number;
  nextScale: number;
  prevPanX: number;
  prevPanY: number;
  focalOffsetX: number;
  focalOffsetY: number;
  deltaMidX: number;
  deltaMidY: number;
  stageW: number;
  stageH: number;
}

/**
 * Pure focal-point pinch-zoom calculator.
 * Keeps the image pixel directly under the 2-finger midpoint anchored under the fingers
 * while clamping pan offsets within elastic stage bounds and guarding zero/NaN divisions.
 */
export function computeFocalZoomPan(params: FocalZoomParams): {
  scale: number;
  panX: number;
  panY: number;
} {
  const safePrev = Number.isFinite(params.prevScale) && params.prevScale > 0.05 ? params.prevScale : 1;
  const clampedScale = Math.max(1, Math.min(MAX_ZOOM_SCALE, Number.isFinite(params.nextScale) ? params.nextScale : 1));
  if (clampedScale <= 1.001) {
    return { scale: 1, panX: 0, panY: 0 };
  }

  const ratio = clampedScale / safePrev;
  const rawPanX =
    params.focalOffsetX - (params.focalOffsetX - (params.prevPanX || 0)) * ratio + (params.deltaMidX || 0);
  const rawPanY =
    params.focalOffsetY - (params.focalOffsetY - (params.prevPanY || 0)) * ratio + (params.deltaMidY || 0);

  const maxX = Math.max(40, ((params.stageW || 360) * (clampedScale - 1)) * 0.56);
  const maxY = Math.max(40, ((params.stageH || 520) * (clampedScale - 1)) * 0.56);

  return {
    scale: clampedScale,
    panX: Math.max(-maxX, Math.min(maxX, Number.isFinite(rawPanX) ? rawPanX : 0)),
    panY: Math.max(-maxY, Math.min(maxY, Number.isFinite(rawPanY) ? rawPanY : 0)),
  };
}

export function transitionViewerGesture(
  state: ViewerGestureState,
  event: ViewerGestureEvent
): { state: ViewerGestureState; sideEffect?: ViewerSideEffect } {
  switch (event.type) {
    case 'PHOTO_CHANGED': {
      return {
        state: {
          ...createInitialViewerState(),
          chromeVisible: state.chromeVisible,
        },
      };
    }

    case 'TAP_STAGE': {
      return {
        state: {
          ...state,
          chromeVisible: !state.chromeVisible,
        },
      };
    }

    case 'TOGGLE_3D_MODE': {
      if (state.mode === 'ZoomRaw') {
        return { state };
      }
      if (state.mode === 'Flip3D') {
        const nearestFront = computeNearestFrontRotation(state.rotationY);
        return {
          state: {
            ...state,
            mode: 'Browse1X',
            rotationY: nearestFront,
            rotationX: 0,
            baseRotationY: nearestFront,
          },
        };
      }
      return {
        state: {
          ...state,
          mode: 'Flip3D',
          zoomScale: 1,
          panX: 0,
          panY: 0,
        },
      };
    }

    case 'EXIT_3D_MODE': {
      const nearestFront = computeNearestFrontRotation(state.rotationY);
      return {
        state: {
          ...state,
          mode: 'Browse1X',
          rotationY: nearestFront,
          rotationX: 0,
          baseRotationY: nearestFront,
        },
      };
    }

    case 'QUICK_FLIP_180': {
      if (state.mode === 'ZoomRaw') {
        return { state };
      }
      const nextBase = (Math.round(state.rotationY / 180) + 1) * 180;
      return {
        state: {
          ...state,
          mode: 'Flip3D',
          rotationY: nextBase,
          rotationX: 0,
          baseRotationY: nextBase,
          zoomScale: 1,
          panX: 0,
          panY: 0,
        },
        sideEffect: 'HAPTIC_FLIP_SNAP',
      };
    }

    case 'SWIPE_END': {
      if (state.mode !== 'Browse1X' || isShowingBackFace(state.rotationY)) {
        return { state };
      }
      if (isInColorOsEdgeGuard(event.startX, event.viewportWidth)) {
        return { state };
      }
      const vx = event.velocityX ?? 0;
      const passedDist = Math.abs(event.deltaX) >= SWIPE_PHOTO_THRESHOLD_PX;
      const passedFlick = Math.abs(vx) >= 0.36 && Math.abs(event.deltaX) >= 20;
      if (!passedDist && !passedFlick) {
        return { state };
      }
      const dir = Math.abs(event.deltaX) >= 12 ? event.deltaX : vx;
      return {
        state,
        sideEffect: dir < 0 ? 'NEXT_PHOTO' : 'PREV_PHOTO',
      };
    }

    case 'DRAG_3D_MOVE': {
      const can3d = state.mode === 'Flip3D' || isShowingBackFace(state.baseRotationY);
      if (!can3d) {
        return { state };
      }
      if (isInColorOsEdgeGuard(event.startX, event.viewportWidth)) {
        return { state };
      }
      const rotY = state.baseRotationY + event.deltaX * 0.86;
      const rotX = Math.max(-15, Math.min(15, -event.deltaY * 0.12));
      return {
        state: {
          ...state,
          mode: 'Flip3D',
          rotationY: rotY,
          rotationX: rotX,
        },
      };
    }

    case 'DRAG_3D_END': {
      const can3d = state.mode === 'Flip3D' || isShowingBackFace(state.baseRotationY);
      if (!can3d) {
        return { state };
      }
      const deltaDeg = state.rotationY - state.baseRotationY;
      const vx = event.velocityX ?? 0;
      let snappedY: number;

      if (Math.abs(deltaDeg) >= FLIP_SNAP_DEG) {
        snappedY = state.baseRotationY + Math.sign(deltaDeg) * 180;
      } else if (Math.abs(vx) >= FLIP_FLICK_VELOCITY && Math.abs(deltaDeg) >= 16) {
        snappedY = state.baseRotationY + Math.sign(vx) * 180;
      } else {
        snappedY = Math.round(state.rotationY / 180) * 180;
      }

      const prevFace = Math.round(state.baseRotationY / 180);
      const snappedFace = Math.round(snappedY / 180);
      const changedFace = snappedFace !== prevFace;
      return {
        state: {
          ...state,
          rotationY: snappedY,
          rotationX: 0,
          baseRotationY: snappedY,
        },
        sideEffect: changedFace ? 'HAPTIC_FLIP_SNAP' : undefined,
      };
    }

    case 'PINCH_ZOOM': {
      if (isShowingBackFace(state.rotationY)) {
        return { state };
      }
      const clamped = Math.max(1, Math.min(MAX_ZOOM_SCALE, event.scale));
      if (clamped > ZOOM_LOCK_THRESHOLD) {
        return {
          state: {
            ...state,
            mode: 'ZoomRaw',
            zoomScale: clamped,
            rotationY: 0,
            rotationX: 0,
            baseRotationY: 0,
            panX: event.panX ?? state.panX,
            panY: event.panY ?? state.panY,
          },
        };
      }
      return {
        state: {
          ...state,
          mode: 'Browse1X',
          zoomScale: 1,
          panX: 0,
          panY: 0,
        },
      };
    }

    case 'PAN_ZOOM': {
      if (state.mode !== 'ZoomRaw') {
        return { state };
      }
      const maxOffset = (state.zoomScale - 1) * 260;
      return {
        state: {
          ...state,
          panX: Math.max(-maxOffset, Math.min(maxOffset, state.panX + event.deltaX)),
          panY: Math.max(-maxOffset, Math.min(maxOffset, state.panY + event.deltaY)),
        },
      };
    }

    case 'DOUBLE_TAP_RESET': {
      if (state.mode === 'ZoomRaw' || state.zoomScale > 1) {
        return {
          state: {
            ...state,
            mode: 'Browse1X',
            zoomScale: 1,
            panX: 0,
            panY: 0,
          },
        };
      }
      if (isShowingBackFace(state.rotationY)) {
        return { state };
      }
      const targetScale = 2.5;
      const fx = event.focalOffsetX ?? 0;
      const fy = event.focalOffsetY ?? 0;
      return {
        state: {
          ...state,
          mode: 'ZoomRaw',
          zoomScale: targetScale,
          panX: -fx * 0.9,
          panY: -fy * 0.9,
          rotationY: 0,
          rotationX: 0,
          baseRotationY: 0,
        },
      };
    }
  }
}
