import type { ViewerMode } from '../types/library';

export const EDGE_GUARD_PX = 32;
export const ZOOM_LOCK_THRESHOLD = 1.05;
export const MAX_ZOOM_SCALE = 5;
export const FLIP_SNAP_DEG = 90;
export const SWIPE_PHOTO_THRESHOLD_PX = 56;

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
  | { type: 'SWIPE_END'; startX: number; deltaX: number; viewportWidth: number }
  | { type: 'DRAG_3D_MOVE'; startX: number; deltaX: number; deltaY: number; viewportWidth: number }
  | { type: 'DRAG_3D_END' }
  | { type: 'PINCH_ZOOM'; scale: number; panX?: number; panY?: number }
  | { type: 'PAN_ZOOM'; deltaX: number; deltaY: number }
  | { type: 'DOUBLE_TAP_RESET' }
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
        return {
          state: {
            ...state,
            mode: 'Browse1X',
            rotationY: 0,
            rotationX: 0,
            baseRotationY: 0,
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
      return {
        state: {
          ...state,
          mode: 'Browse1X',
          rotationY: 0,
          rotationX: 0,
          baseRotationY: 0,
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
      if (state.mode !== 'Browse1X') {
        return { state };
      }
      if (isInColorOsEdgeGuard(event.startX, event.viewportWidth)) {
        return { state };
      }
      if (Math.abs(event.deltaX) < SWIPE_PHOTO_THRESHOLD_PX) {
        return { state };
      }
      return {
        state,
        sideEffect: event.deltaX < 0 ? 'NEXT_PHOTO' : 'PREV_PHOTO',
      };
    }

    case 'DRAG_3D_MOVE': {
      if (state.mode !== 'Flip3D') {
        return { state };
      }
      if (isInColorOsEdgeGuard(event.startX, event.viewportWidth)) {
        return { state };
      }
      const rotY = state.baseRotationY + event.deltaX * 0.78;
      const rotX = Math.max(-15, Math.min(15, -event.deltaY * 0.12));
      return {
        state: {
          ...state,
          rotationY: rotY,
          rotationX: rotX,
        },
      };
    }

    case 'DRAG_3D_END': {
      if (state.mode !== 'Flip3D') {
        return { state };
      }
      const prevFace = Math.round(state.baseRotationY / 180);
      const snappedFace = Math.round(state.rotationY / 180);
      const snappedY = snappedFace * 180;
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
      // Cannot pinch-zoom raw photo while viewing backside note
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
      const maxOffset = (state.zoomScale - 1) * 240;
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
      return {
        state: {
          ...state,
          mode: 'ZoomRaw',
          zoomScale: 2.5,
          rotationY: 0,
          rotationX: 0,
          baseRotationY: 0,
        },
      };
    }
  }
}
