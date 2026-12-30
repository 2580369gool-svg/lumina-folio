import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { ViewfinderStudioModal } from '../src/components/ViewfinderStudioModal';
import {
  CAMERA_DEVICES,
  matchCameraDeviceByExif,
  pickRandomCameraDevice,
} from '../src/data/camera-devices';
import {
  computeCoverCropRect,
  computePosterLayout,
  DEFAULT_POSTER_STATE,
  PAPER_COLOR_PRESETS,
  renderViewfinderPoster,
} from '../src/media/viewfinder-poster';
import { getScrollLockCount, resetScrollLockForTests } from '../src/state/scroll-lock';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

const makePhoto = (id: string, make?: string, model?: string): PhotoItem =>
  ({
    id,
    collectionNumber: `NO.${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 2048 * 1024,
    width: 4000,
    height: 3000,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1700000000000,
    exif: { make, model },
    palette: ['#d97706', '#0369a1', '#312e81'],
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: `Work ${id}`,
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

describe('Viewfinder Poster Studio (取景印相)', () => {
  it('ships all 6 camera WebP backplates with valid normalized screenRect coordinates', () => {
    expect(CAMERA_DEVICES).toHaveLength(6);
    for (const dev of CAMERA_DEVICES) {
      const diskPath = path.resolve('public', dev.imageSrc.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(dev.screenRect.x).toBeGreaterThan(0);
      expect(dev.screenRect.y).toBeGreaterThan(0);
      expect(dev.screenRect.x + dev.screenRect.w).toBeLessThanOrEqual(1);
      expect(dev.screenRect.y + dev.screenRect.h).toBeLessThanOrEqual(1);
    }
  });

  it('auto-matches camera backplates from EXIF make/model and falls back to first device', () => {
    const fuji = matchCameraDeviceByExif({ make: 'FUJIFILM', model: 'X-T5' });
    expect(fuji.matched).toBe(true);
    expect(fuji.device.id).toBe('fujifilm-x-t6');

    const hasselblad = matchCameraDeviceByExif({ make: 'Hasselblad', model: 'X2D 100C' });
    expect(hasselblad.matched).toBe(true);
    expect(hasselblad.device.id).toBe('hasselblad-x2d-ii-100c');

    const dji = matchCameraDeviceByExif({ make: 'DJI', model: 'Osmo Pocket 3' });
    expect(dji.matched).toBe(true);
    expect(dji.device.id).toBe('dji-osmo-pocket-3');

    const unknown = matchCameraDeviceByExif({ make: 'OPPO', model: 'Find X9 Pro' });
    expect(unknown.matched).toBe(false);
    expect(unknown.device.id).toBe(CAMERA_DEVICES[0].id);

    const rnd = pickRandomCameraDevice(CAMERA_DEVICES[0].id);
    expect(rnd.id).not.toBe(CAMERA_DEVICES[0].id);
  });

  it('computes consistent poster geometry across landscape top-bottom and portrait side-by-side layouts', () => {
    const device = CAMERA_DEVICES[0];
    // Landscape photo (4000x3000) stays top-bottom
    const layout45 = computePosterLayout(1440, 4000, 3000, device, '4:5');
    expect(layout45.layoutMode).toBe('top-bottom');
    expect(layout45.bottomH).toBe(1800);
    expect(layout45.photoRect.y).toBe(layout45.topH);
    expect(layout45.backdropRect.y).toBe(0);
    expect(layout45.screenRect.w).toBeGreaterThan(100);
    expect(layout45.screenRect.h).toBeGreaterThan(100);

    const layoutSquare = computePosterLayout(1440, 3000, 3000, device, '1:1');
    expect(layoutSquare.layoutMode).toBe('top-bottom');
    expect(layoutSquare.bottomH).toBe(1440);

    const crop = computeCoverCropRect(4000, 3000, 1440, 1800, 2.8, 1, -1);
    expect(crop.sx).toBeGreaterThanOrEqual(0);
    expect(crop.sy).toBeGreaterThanOrEqual(0);
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(4000.01);
    expect(crop.sy + crop.sh).toBeLessThanOrEqual(3000.01);

    // Portrait photo (2000x3000) automatically switches to left-photo / right-camera side-by-side layout
    // with 90deg CW portrait grip (grip at bottom, EVF on right, LCD in upper-left)
    const portraitLayout = computePosterLayout(2160, 2000, 3000, device, 'original', 'portrait');
    expect(portraitLayout.layoutMode).toBe('side-by-side');
    expect(portraitLayout.photoRect.x).toBe(0);
    expect(portraitLayout.photoRect.w).toBe(1080);
    expect(portraitLayout.backdropRect.x).toBe(1080);
    expect(portraitLayout.backdropRect.w).toBe(1080);
    expect(portraitLayout.canvasH).toBe(1620);
    expect(portraitLayout.rotated90CW).toBe(true);
    expect(portraitLayout.deviceRect.x).toBeGreaterThan(portraitLayout.backdropRect.x);
    expect(portraitLayout.deviceRect.h).toBeGreaterThan(portraitLayout.deviceRect.w);
    expect(portraitLayout.screenRect.h).toBeGreaterThan(portraitLayout.screenRect.w);
    expect(portraitLayout.screenRect.x).toBeGreaterThanOrEqual(portraitLayout.deviceRect.x);
    expect(portraitLayout.screenRect.x + portraitLayout.screenRect.w).toBeLessThanOrEqual(
      portraitLayout.deviceRect.x + portraitLayout.deviceRect.w
    );

    // Native vertical camera (DJI Osmo Pocket 3) stays upright (0deg) in side-by-side portrait mode
    const pocket3 = CAMERA_DEVICES.find((d) => d.id === 'dji-osmo-pocket-3')!;
    const pocketLayout = computePosterLayout(2160, 2000, 3000, pocket3, 'original', 'landscape');
    expect(pocketLayout.layoutMode).toBe('side-by-side');
    expect(pocketLayout.rotated90CW).toBe(false);
    expect(pocketLayout.deviceRect.x).toBeGreaterThan(pocketLayout.backdropRect.x);
  });

  it('renders ViewfinderStudioModal with EXIF auto-match, tap-to-hide UI, 90deg portrait grip & large photo picker preview', () => {
    const photo1 = makePhoto('101', 'Nikon Corporation', 'NIKON Z 8');
    const photo2 = { ...makePhoto('102', 'FUJIFILM', 'X-T6'), width: 3000, height: 4000 };
    const modalProps = {
      photos: [photo1, photo2],
      initialPhotoId: photo1.id,
      thumbUrls: { [photo1.id]: 'blob:thumb-101', [photo2.id]: 'blob:thumb-102' },
      palettes: {
        [photo1.id]: {
          photoId: photo1.id,
          swatches: ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7'] as [
            string,
            string,
            string,
            string,
            string,
          ],
          h: 10,
          s: 70,
          l: 50,
          family: 'red' as const,
        },
      },
      onLoadOriginalUrl: vi.fn(async () => 'blob:orig-101'),
      onClose: vi.fn(),
      onNotify: vi.fn(),
    };

    // Start closed then open to catch any conditional React Hook ordering violations
    const { container, rerender } = render(<ViewfinderStudioModal open={false} {...modalProps} />);
    rerender(<ViewfinderStudioModal open={true} {...modalProps} />);

    expect(getScrollLockCount()).toBe(1);
    expect(screen.getByText('Nikon Z8')).toBeTruthy();
    expect(screen.getByText('EXIF 匹配')).toBeTruthy();

    // Tap canvas toggles immersive mode (hides surrounding chrome)
    const canvas = screen.getByLabelText('取景印相实时预览画布');
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 180, clientY: 220 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 180, clientY: 220 });
    expect(container.querySelector('.vf-root.is-immersive')).toBeTruthy();
    fireEvent.pointerDown(canvas, { pointerId: 2, clientX: 180, clientY: 220 });
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 180, clientY: 220 });
    expect(container.querySelector('.vf-root.is-immersive')).toBeNull();

    // Step to portrait photo2 -> auto-matches FUJIFILM X-T6 & auto-rotates to 90deg portrait grip
    fireEvent.click(screen.getByLabelText('下一张作品'));
    expect(screen.getByText('FUJIFILM X-T6')).toBeTruthy();
    expect(screen.getByText('竖握 90°')).toBeTruthy();

    // Open 3-column photo picker & test large lightbox preview
    fireEvent.click(screen.getByLabelText('打开馆藏作品列表'));
    fireEvent.click(screen.getByLabelText('查看大图 NO.101'));
    expect(screen.getByLabelText('选图大图预览')).toBeTruthy();
    fireEvent.click(screen.getByText('选用这张'));
    expect(screen.getByText('Nikon Z8')).toBeTruthy();

    // Switch to Device tab & test orientation / screen fit / random switch
    fireEvent.click(screen.getByRole('tab', { name: /机身/ }));
    expect(screen.getByText('屏内铺满')).toBeTruthy();
    fireEvent.click(screen.getByText('屏内铺满'));
    expect(screen.getByText('屏内完整')).toBeTruthy();
    expect(screen.getByText('随机一台')).toBeTruthy();
    fireEvent.click(screen.getByText('随机一台'));

    // Switch to Backdrop tab & test solid paper + 5 photo swatches
    fireEvent.click(screen.getByRole('tab', { name: /背景/ }));
    fireEvent.click(screen.getByText('纯色艺术纸'));
    expect(PAPER_COLOR_PRESETS).toHaveLength(6);
    expect(screen.getByLabelText('纸色 米白')).toBeTruthy();
    expect(screen.getByLabelText('照片主色 #EF4444')).toBeTruthy();
  });

  it('exposes quick Viewfinder shortcut in ImmersiveViewer action bar', () => {
    const photo = makePhoto('202', 'RICOH IMAGING', 'RICOH GR IIIx');
    const onOpenInViewfinder = vi.fn();

    render(
      <ImmersiveViewer
        photos={[photo]}
        currentIndex={0}
        thumbUrls={{ [photo.id]: 'blob:thumb-202' }}
        albums={[]}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
        onUpdateMeta={vi.fn(async () => undefined)}
        onUpdateNote={vi.fn(async () => undefined)}
        onDeletePhoto={vi.fn(async () => undefined)}
        onOpenInViewfinder={onOpenInViewfinder}
      />
    );

    fireEvent.click(screen.getByText('取景印相'));
    expect(onOpenInViewfinder).toHaveBeenCalledWith(photo);
  });

  it('paints camera ambient/floor shadows strictly BEFORE LCD screen photo so preview LCD never darkens', () => {
    const events: string[] = [];
    const fakeGrad = { addColorStop: vi.fn() };
    const fakeCtx = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'medium',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      arc: vi.fn(() => events.push('shadow-arc')),
      fill: vi.fn(() => events.push('shadow-fill')),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => fakeGrad),
      createLinearGradient: vi.fn(() => fakeGrad),
      drawImage: vi.fn((img: unknown) => {
        if (img === fakeDevice) events.push('draw-device');
        else if (img === fakePhoto) events.push('draw-photo');
      }),
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
    } as unknown as HTMLCanvasElement;
    const fakePhoto = { naturalWidth: 4000, naturalHeight: 3000 } as HTMLImageElement;
    const fakeDevice = { naturalWidth: 1200, naturalHeight: 895 } as HTMLImageElement;

    renderViewfinderPoster({
      canvas: fakeCanvas,
      canvasW: 600,
      photoImg: fakePhoto,
      deviceImg: fakeDevice,
      device: CAMERA_DEVICES[0],
      state: { ...DEFAULT_POSTER_STATE, backgroundMode: 'solid' },
      highQuality: false,
    });

    const lastShadowIdx = events.lastIndexOf('shadow-fill');
    const lcdPhotoIdx = events.lastIndexOf('draw-photo');
    const deviceIdx = events.indexOf('draw-device');
    expect(lastShadowIdx).toBeGreaterThan(-1);
    expect(lcdPhotoIdx).toBeGreaterThan(lastShadowIdx);
    expect(deviceIdx).toBeGreaterThan(lcdPhotoIdx);
  });
});
