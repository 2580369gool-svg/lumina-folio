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
  PAPER_COLOR_PRESETS,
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

  it('computes consistent poster geometry and bounded cover-crop coordinates across aspects & zoom', () => {
    const device = CAMERA_DEVICES[0];
    const layout45 = computePosterLayout(1440, 4000, 3000, device, '4:5');
    expect(layout45.bottomH).toBe(1800);
    expect(layout45.screenRect.w).toBeGreaterThan(100);
    expect(layout45.screenRect.h).toBeGreaterThan(100);

    const layoutSquare = computePosterLayout(1440, 4000, 3000, device, '1:1');
    expect(layoutSquare.bottomH).toBe(1440);

    const crop = computeCoverCropRect(4000, 3000, 1440, 1800, 1.5, 1, -1);
    expect(crop.sx).toBeGreaterThanOrEqual(0);
    expect(crop.sy).toBeGreaterThanOrEqual(0);
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(4000.01);
    expect(crop.sy + crop.sh).toBeLessThanOrEqual(3000.01);
  });

  it('renders ViewfinderStudioModal with EXIF auto-match, 3 control tabs, 6 paper presets & 5 photo swatches', () => {
    const photo = makePhoto('101', 'Nikon Corporation', 'NIKON Z 8');
    render(
      <ViewfinderStudioModal
        open={true}
        photos={[photo]}
        initialPhotoId={photo.id}
        thumbUrls={{ [photo.id]: 'blob:thumb-101' }}
        palettes={{
          [photo.id]: {
            photoId: photo.id,
            swatches: ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7'],
            h: 10,
            s: 70,
            l: 50,
            family: 'red',
          },
        }}
        onLoadOriginalUrl={vi.fn(async () => 'blob:orig-101')}
        onClose={vi.fn()}
        onNotify={vi.fn()}
      />
    );

    expect(getScrollLockCount()).toBe(1);
    expect(screen.getByText('Nikon Z8')).toBeTruthy();
    expect(screen.getByText('EXIF 自动匹配')).toBeTruthy();

    // Switch to Device tab & test random device switch
    fireEvent.click(screen.getByRole('tab', { name: /机身/ }));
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
});
