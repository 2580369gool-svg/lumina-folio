import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingDock } from '../src/components/FloatingDock';
import { ImportActionSheet, PermissionGuideModal } from '../src/components/PermissionGuideModal';
import { PhotoCard3D } from '../src/components/PhotoCard3D';
import { SpectrumWallView } from '../src/components/SpectrumWallView';
import {
  classifyColorFamily,
  extractPaletteFromRgba,
  getPhotoColorFamilies,
  loadPaletteCache,
  removePaletteCacheEntry,
  savePaletteCache,
  sortPhotosBySpectrum,
  type PhotoPaletteEntry,
} from '../src/media/palette-extractor';
import { getScrollLockCount, resetScrollLockForTests } from '../src/state/scroll-lock';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  } catch {
    // Ignore
  }
});

const makePhoto = (id: string, palette: [string, string, string]): PhotoItem =>
  ({
    id,
    collectionNumber: `NO.${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 1024 * 1024,
    width: 1200,
    height: 1600,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1,
    exif: { model: 'OPPO Find X9 Pro' },
    palette,
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    framingMode: 'borderless',
    isLivePhoto: true,
    liveVideoPath: `live/${id}.mp4`,
    backNote: {
      title: `Work ${id}`,
      content: '光影记录',
      locationText: '成都',
      fontFamily: 'serif-cn',
      fontSize: 'md',
      textAlign: 'left',
      bold: false,
      italic: false,
      inkColor: '#FDE68A',
      showPostmark: true,
    },
  }) as PhotoItem;

describe('Batch 3: Live Photo <video> controls suppression & 3D backside swatches', () => {
  it('renders live <video> without controls/poster and with anti-overlay attributes, plus CSS rules', () => {
    const css = fs.readFileSync(path.resolve('src/styles/components.css'), 'utf8');
    expect(css).toContain('video::-webkit-media-controls-overlay-play-button');
    expect(css).toContain('display: none !important');

    const onCopyColorHex = vi.fn();
    const onExploreSimilarColor = vi.fn();
    const photo = makePhoto('001', ['#ef4444', '#f59e0b', '#38bdf8']);

    const { container } = render(
      <PhotoCard3D
        photo={photo}
        displayUrl="blob:img"
        rotationY={0}
        rotationX={0}
        liveVideoUrl="blob:live-mp4"
        playingLive={true}
        onCopyColorHex={onCopyColorHex}
        onExploreSimilarColor={onExploreSimilarColor}
      />
    );

    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).toBeTruthy();
    expect(video.hasAttribute('controls')).toBe(false);
    expect(video.hasAttribute('poster')).toBe(false);
    expect(video.getAttribute('webkit-playsinline')).toBe('true');
    expect(video.getAttribute('controlslist')).toContain('nodownload');

    const swatchBtn = screen.getByLabelText('复制色值 #EF4444');
    fireEvent.click(swatchBtn);
    expect(onCopyColorHex).toHaveBeenCalledWith('#EF4444');

    fireEvent.click(screen.getByText('同色系'));
    expect(onExploreSimilarColor).toHaveBeenCalledWith('red');
  });
});

describe('Batch 3: Dock 5-item layout, ImportActionSheet & PermissionGuideModal', () => {
  it('renders symmetrical 5-item dock without Watermark Studio or standalone camera button', () => {
    const onOpenImportMenu = vi.fn();
    const onOpenSpectrum = vi.fn();
    render(
      <FloatingDock
        activeSection="gallery"
        hasPhotos={true}
        onGoGallery={vi.fn()}
        onOpenBlindBox={vi.fn()}
        onOpenImportMenu={onOpenImportMenu}
        onOpenSpectrum={onOpenSpectrum}
        onOpenSettings={vi.fn()}
      />
    );

    expect(screen.getByText('展厅')).toBeTruthy();
    expect(screen.getByText('拾光抽卡')).toBeTruthy();
    expect(screen.getByText('入馆')).toBeTruthy();
    expect(screen.getByText('光影色谱')).toBeTruthy();
    expect(screen.getByText('设置')).toBeTruthy();
    expect(screen.queryByText('水印工坊')).toBeNull();
    expect(screen.queryByLabelText('调用相机拍摄')).toBeNull();

    fireEvent.click(screen.getByLabelText('入馆菜单'));
    expect(onOpenImportMenu).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('光影色谱'));
    expect(onOpenSpectrum).toHaveBeenCalledTimes(1);
  });

  it('opens ImportActionSheet with album/camera options & PermissionGuideModal with settings jump', () => {
    const onPickAlbum = vi.fn();
    const onTakePhoto = vi.fn();
    const onCloseSheet = vi.fn();

    render(
      <ImportActionSheet
        open={true}
        onClose={onCloseSheet}
        onPickAlbum={onPickAlbum}
        onTakePhoto={onTakePhoto}
      />
    );

    expect(getScrollLockCount()).toBe(1);
    fireEvent.click(screen.getByText('从相册导入'));
    expect(onPickAlbum).toHaveBeenCalledTimes(1);

    cleanup();
    const onOpenSettings = vi.fn();
    render(
      <PermissionGuideModal
        open={true}
        scope="camera"
        onOpenSettings={onOpenSettings}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('需要相机拍摄权限')).toBeTruthy();
    fireEvent.click(screen.getByText('去设置开启'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});

describe('Batch 3: Palette Extractor & SpectrumWallView', () => {
  it('extracts 5 swatches from RGBA buffer, classifies color families, caches & cleans on delete', () => {
    const buf = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i += 1) {
      buf[i * 4] = 30;
      buf[i * 4 + 1] = 144;
      buf[i * 4 + 2] = 255;
      buf[i * 4 + 3] = 255;
    }
    const entry = extractPaletteFromRgba('p-blue', buf);
    expect(entry.swatches).toHaveLength(5);
    expect(entry.family).toBe('blue');
    expect(classifyColorFamily(120, 8, 50)).toBe('mono');

    savePaletteCache({ 'p-blue': entry });
    expect(loadPaletteCache()['p-blue']?.family).toBe('blue');
    removePaletteCacheEntry('p-blue');
    expect(loadPaletteCache()['p-blue']).toBeUndefined();
  });

  it('sorts rainbow wall continuously by hue with monochrome at the end and filters by color family', () => {
    const pBlue = makePhoto('1', ['#2563eb', '#38bdf8', '#1e3a8a']);
    const pRed = makePhoto('2', ['#dc2626', '#ef4444', '#7f1d1d']);
    const pMono = makePhoto('3', ['#94a3b8', '#64748b', '#1e293b']);
    const palettes: Record<string, PhotoPaletteEntry> = {
      '1': { photoId: '1', swatches: ['#2563eb', '#38bdf8', '#1e3a8a', '#60a5fa', '#93c5fd'], h: 220, s: 80, l: 50, family: 'blue' },
      '2': { photoId: '2', swatches: ['#dc2626', '#ef4444', '#7f1d1d', '#f87171', '#fca5a5'], h: 5, s: 82, l: 50, family: 'red' },
      '3': { photoId: '3', swatches: ['#94a3b8', '#64748b', '#475569', '#334155', '#1e293b'], h: 210, s: 8, l: 50, family: 'mono' },
    };

    const allSorted = sortPhotosBySpectrum([pMono, pBlue, pRed], palettes, 'all');
    expect(allSorted.map((p) => p.id)).toEqual(['2', '1', '3']);

    const onSelectFamily = vi.fn();
    const onSelectPhoto = vi.fn();
    const { container } = render(
      <SpectrumWallView
        photos={[pBlue, pRed, pMono]}
        thumbUrls={{ '1': 'blob:1', '2': 'blob:2', '3': 'blob:3' }}
        palettes={palettes}
        selectedFamily="all"
        onSelectFamily={onSelectFamily}
        onSelectPhoto={onSelectPhoto}
      />
    );

    expect(screen.getByText('光影色谱')).toBeTruthy();
    expect(container.querySelector('.spectrum-swatch-strip')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /黑白灰/ }));
    expect(onSelectFamily).toHaveBeenCalledWith('mono');
  });

  it('reuses multi-color photos across multiple prominent color families (e.g. both red and green)', () => {
    // Half vivid red pixels, half vivid green pixels
    const buf = new Uint8ClampedArray(20 * 4);
    for (let i = 0; i < 10; i++) {
      buf[i * 4] = 225;
      buf[i * 4 + 1] = 35;
      buf[i * 4 + 2] = 35;
      buf[i * 4 + 3] = 255;
    }
    for (let i = 10; i < 20; i++) {
      buf[i * 4] = 34;
      buf[i * 4 + 1] = 197;
      buf[i * 4 + 2] = 94;
      buf[i * 4 + 3] = 255;
    }

    const entry = extractPaletteFromRgba('p-red-green', buf);
    const fams = getPhotoColorFamilies(entry);
    expect(fams).toContain('red');
    expect(fams).toContain('green');

    const pRG = makePhoto('p-red-green', ['#e12323', '#22c55e', '#14532d']);
    const pBlue = makePhoto('p-blue-only', ['#2563eb', '#38bdf8', '#1e3a8a']);
    const palettes: Record<string, PhotoPaletteEntry> = {
      'p-red-green': entry,
      'p-blue-only': {
        photoId: 'p-blue-only',
        swatches: ['#2563eb', '#38bdf8', '#1e3a8a', '#60a5fa', '#93c5fd'],
        h: 220,
        s: 80,
        l: 50,
        family: 'blue',
        families: ['blue'],
      },
    };

    expect(sortPhotosBySpectrum([pRG, pBlue], palettes, 'red').map((p) => p.id)).toEqual(['p-red-green']);
    expect(sortPhotosBySpectrum([pRG, pBlue], palettes, 'green').map((p) => p.id)).toEqual(['p-red-green']);
    expect(sortPhotosBySpectrum([pRG, pBlue], palettes, 'all')).toHaveLength(2);
  });
});
