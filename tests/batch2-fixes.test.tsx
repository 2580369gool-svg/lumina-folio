import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GalleryHeader } from '../src/components/GalleryHeader';
import { GalleryViews } from '../src/components/GalleryViews';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import {
  computeNearestFrontRotation,
  createInitialViewerState,
  transitionViewerGesture,
} from '../src/state/viewer-gesture-machine';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
  vi.useRealTimers();
});

const makePhoto = (id: string, num: string, focal = 35): PhotoItem =>
  ({
    id,
    collectionNumber: num,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 2 * 1024 * 1024,
    width: 1600,
    height: 1200,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1000,
    exif: {
      model: 'OPPO Find X9 Pro',
      focalLengthEquivalent: focal,
      fNumber: 1.8,
      exposureTime: '1/120s',
      iso: 1600,
    },
    palette: ['#d97706', '#0369a1', '#312e81'],
    albumIds: [],
    rating: 4,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: '',
      content: '',
      locationText: '',
      fontFamily: 'serif-cn',
      fontSize: 'md',
      textAlign: 'left',
      bold: false,
      italic: false,
      inkColor: '#FDE68A',
      showPostmark: true,
    },
  }) as PhotoItem;

describe('Batch 2: 3D shortest-path front reset', () => {
  it('snaps multi-turn 3D rotation to nearest 360deg front face instead of unwinding to 0', () => {
    expect(computeNearestFrontRotation(720)).toBe(720);
    expect(computeNearestFrontRotation(540)).toBe(720);
    expect(computeNearestFrontRotation(-540)).toBe(-360);

    const spun = {
      ...createInitialViewerState(),
      mode: 'Flip3D' as const,
      rotationY: 720,
      baseRotationY: 720,
    };
    const exited = transitionViewerGesture(spun, { type: 'EXIT_3D_MODE' }).state;
    expect(exited.mode).toBe('Browse1X');
    expect(exited.rotationY).toBe(720);
  });
});

describe('Batch 2: GalleryHeader & GalleryViews UI streamlining', () => {
  it('removes 器材快筛 tab and places 重置 chip at the end so focal chips do not shift', () => {
    const snap = createEmptyLibrarySnapshot();
    const { container } = render(
      <GalleryHeader
        settings={snap.settings}
        photoCount={3}
        activeTab="gallery"
        onTabChange={vi.fn()}
        viewMode="masonry"
        onViewModeChange={vi.fn()}
        filter={{ focalLength: '35mm' }}
        onFilterChange={vi.fn()}
        facets={{ focalLengths: ['23mm', '35mm'], cameras: ['OPPO'], masterpieceCount: 1 }}
        albums={[]}
        onStartSlideshow={vi.fn()}
        onOpenAlbumManager={vi.fn()}
      />
    );

    expect(screen.queryByText('器材快筛')).toBeNull();
    const chipButtons = Array.from(container.querySelectorAll('.chip-row button'));
    expect(chipButtons[chipButtons.length - 1]?.textContent).toContain('重置');
  });

  it('removes bottom-right focal/NO badges in masonry and prev/next buttons in deck3d', () => {
    const p1 = makePhoto('p1', 'NO.001', 23);
    const p2 = makePhoto('p2', 'NO.002', 47);

    const { container, rerender } = render(
      <GalleryViews
        activeTab="gallery"
        allPhotosCount={2}
        hasSamples={false}
        photos={[p1, p2]}
        albums={[]}
        allPhotos={[p1, p2]}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        viewMode="masonry"
        onSelectPhoto={vi.fn()}
        onTriggerImport={vi.fn()}
        onLoadSamples={vi.fn()}
        onClearSamples={vi.fn()}
        onSelectAlbum={vi.fn()}
        onOpenAlbumManager={vi.fn()}
      />
    );

    expect(container.querySelector('.card-micro-pill')).toBeNull();
    expect(screen.queryByText('23mm')).toBeNull();
    const img = container.querySelector('img.card-media');
    expect(img?.getAttribute('decoding')).toBe('async');

    rerender(
      <GalleryViews
        activeTab="gallery"
        allPhotosCount={2}
        hasSamples={false}
        photos={[p1, p2]}
        albums={[]}
        allPhotos={[p1, p2]}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        viewMode="deck3d"
        onSelectPhoto={vi.fn()}
        onTriggerImport={vi.fn()}
        onLoadSamples={vi.fn()}
        onClearSamples={vi.fn()}
        onSelectAlbum={vi.fn()}
        onOpenAlbumManager={vi.fn()}
      />
    );

    expect(screen.getByText('NO.001')).toBeTruthy();
    expect(screen.queryByText('上一幅')).toBeNull();
    expect(screen.queryByText('下一幅')).toBeNull();
    expect(screen.queryByText(/RAW ORIGINAL/)).toBeNull();
  });
});

describe('Batch 2: ImmersiveViewer layout stability & shadow parity', () => {
  it('omits 3D top hint banner to prevent layout jump, keeps only 4 EXIF tokens, floats live controls out of flow, and wraps adjacent slides with matching frame class', () => {
    const p1 = { ...makePhoto('p1', 'NO.001', 35), isLivePhoto: true, liveVideoPath: 'live/p1.mp4' };
    const p2 = makePhoto('p2', 'NO.002', 50);

    const { container } = render(
      <ImmersiveViewer
        photos={[p1, p2]}
        currentIndex={0}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        albums={[]}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
        onLoadOriginalUrl={vi.fn(async () => 'blob:raw')}
        onUpdateMeta={vi.fn(async () => undefined)}
        onUpdateNote={vi.fn(async () => undefined)}
        onDeletePhoto={vi.fn(async () => undefined)}
      />
    );

    // Live photo controls render inside fixed-height bottom EXIF plaque row-2 (never covering photo or shifting stage height)
    const topFloating = container.querySelector('.viewer-top-floating');
    expect(topFloating?.textContent).not.toContain('实况');
    const plaqueRow2 = container.querySelector('.plaque-row-2');
    expect(plaqueRow2?.textContent).toContain('实况');

    // Adjacent slide carries the same framing class/shadow as active PhotoCard3D
    const nextSlide = container.querySelector('[data-adjacent-slide="p2"]');
    expect(nextSlide?.querySelector('.frame-borderless')).toBeTruthy();

    // Bottom EXIF plaque shows only focal, aperture, shutter, ISO (no resolution/MB)
    expect(plaqueRow2?.textContent).toContain('35mm');
    expect(plaqueRow2?.textContent).toContain('f/1.8');
    expect(plaqueRow2?.textContent).toContain('1/120s');
    expect(plaqueRow2?.textContent).toContain('ISO 1600');
    expect(plaqueRow2?.textContent).not.toContain('1600×1200');
    expect(plaqueRow2?.textContent).not.toContain('MB');

    // Entering Flip3D or flipping face never renders the orange top hint pill
    fireEvent.click(screen.getByRole('button', { name: /3D 把玩/ }));
    expect(screen.queryByText(/3D 把玩 · 任意位置左右拖动翻转/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /翻面/ }));
    expect(screen.queryByText(/任意位置左右拖动翻转/)).toBeNull();
  });
});
