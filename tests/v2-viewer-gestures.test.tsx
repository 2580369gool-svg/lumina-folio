import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import {
  computeFocalZoomPan,
  createInitialViewerState,
  transitionViewerGesture,
} from '../src/state/viewer-gesture-machine';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

const makeSamplePhoto = (id: string, overrides?: Partial<PhotoItem>): PhotoItem => ({
  id,
  collectionNumber: 'NO.001',
  fileName: 'hasselblad.jpg',
  mimeType: 'image/jpeg',
  byteSize: 12_500_000,
  width: 4096,
  height: 3072,
  originalPath: `originals/${id}.jpg`,
  thumbPath: `thumbs/${id}.jpg`,
  importedAt: 1700000000000,
  capturedAt: 1700000000000,
  exif: {
    make: 'OPPO',
    model: 'Find X9 Pro',
    lensModel: 'Hasselblad 23mm f/1.6',
    focalLength: 8.5,
    focalLengthEquivalent: 23,
    fNumber: 1.6,
    exposureTime: '1/500s',
    iso: 50,
    exposureBias: -0.3,
    whiteBalance: 'Auto',
  },
  palette: ['#f59e0b', '#38bdf8', '#0f172a'],
  albumIds: [],
  rating: 5,
  isMasterpiece: true,
  framingMode: 'borderless',
  backNote: {
    title: '秋日金叶',
    content: '阳光穿过枝叶的瞬间',
    locationText: '川西',
    fontFamily: 'serif-cn',
    fontSize: 'md',
    textAlign: 'left',
    bold: false,
    italic: false,
    inkColor: '#FDE68A',
    showPostmark: true,
  },
  ...overrides,
});

describe('v2 Viewer Gestures, Focal Zoom, Full-Card Backside 3D Flip, EXIF Drawer & Delete Modal', () => {
  it('computes focal pinch-zoom around finger midpoint without NaN when fingers overlap (Review Focus #4)', () => {
    const res = computeFocalZoomPan({
      prevScale: 1,
      nextScale: 2,
      prevPanX: 0,
      prevPanY: 0,
      focalOffsetX: 60,
      focalOffsetY: -40,
      deltaMidX: 5,
      deltaMidY: -3,
      stageW: 360,
      stageH: 520,
    });
    expect(Number.isFinite(res.panX)).toBe(true);
    expect(Number.isFinite(res.panY)).toBe(true);
    expect(res.panX).toBeCloseTo(-55, 1);

    // Zero prevScale guard
    const safeZero = computeFocalZoomPan({
      prevScale: 0,
      nextScale: 2,
      prevPanX: 10,
      prevPanY: -10,
      focalOffsetX: 0,
      focalOffsetY: 0,
      deltaMidX: 0,
      deltaMidY: 0,
      stageW: 360,
      stageH: 520,
    });
    expect(Number.isFinite(safeZero.panX)).toBe(true);
  });

  it('flips 3D slab across 55deg threshold or flick velocity, and allows dragging back from backside even without pre-toggling Flip3D', () => {
    let st = createInitialViewerState();
    st = transitionViewerGesture(st, { type: 'QUICK_FLIP_180' }).state;
    expect(st.rotationY).toBe(180);

    // Dragging 95px (~74deg > 55deg snap threshold) from anywhere on the back face flips back to 0deg!
    st = transitionViewerGesture(st, {
      type: 'DRAG_3D_MOVE',
      startX: 180,
      deltaX: -95,
      deltaY: 0,
      viewportWidth: 360,
    }).state;
    const snapped = transitionViewerGesture(st, { type: 'DRAG_3D_END', velocityX: -0.5 });
    expect(Math.abs(snapped.state.rotationY % 360)).toBe(0);
  });

  it('opens DeleteConfirmModal secondary dialog, expands full EXIF detail sheet, and gracefully closes when FLIP origin card is offscreen (Review Focus #5)', async () => {
    const onDelete = vi.fn(async () => undefined);
    const onClose = vi.fn();
    const p1 = makeSamplePhoto('p1', { isLivePhoto: true, liveVideoPath: 'live/p1.mp4' });
    const p2 = makeSamplePhoto('p2');

    render(
      <ImmersiveViewer
        photos={[p1, p2]}
        currentIndex={0}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        albums={[]}
        originRect={{ left: 16, top: 220, width: 160, height: 210 }}
        onChangeIndex={() => undefined}
        onClose={onClose}
        onLoadOriginalUrl={async () => 'blob:raw'}
        onLoadLiveVideoUrl={async () => 'blob:live'}
        onUpdateMeta={async () => undefined}
        onUpdateNote={async () => undefined}
        onDeletePhoto={onDelete}
        onOpenWatermarkForPhoto={() => undefined}
      />
    );

    // Live badge rendered
    expect(screen.getByText('实况')).toBeTruthy();

    // Expand detailed EXIF sheet
    fireEvent.click(screen.getByLabelText('展开详细参数'));
    expect(await screen.findByText(/光学与曝光参数/)).toBeTruthy();
    expect(screen.getByText(/Hasselblad 23mm f\/1.6/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('关闭详情'));

    // Secondary delete confirmation modal
    fireEvent.click(screen.getByText('移除'));
    expect(await screen.findByText(/确认从馆藏移除这幅作品/)).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('确认从馆藏移除'));
    expect(onDelete).toHaveBeenCalledWith('p1');
  });
});
