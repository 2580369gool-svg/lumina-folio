import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AmbientBackdrop } from '../src/components/AmbientBackdrop';
import { distributeMasonryColumns } from '../src/components/GalleryViews';
import { PhotoCard3D } from '../src/components/PhotoCard3D';
import { EDGE_GUARD_PX } from '../src/state/viewer-gesture-machine';
import { LibraryRepository, sanitizeImportedTitle } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
});

describe('OPPO Find X9 Pro (PLG110 / ColorOS 17) Real-Device Bug Regressions', () => {
  it('1. sanitizeImportedTitle strips Android MediaStore IDs, screenshots, downloaded filenames, and raw sourceFileName while keeping handwritten titles', async () => {
    expect(sanitizeImportedTitle('19366')).toBe('');
    expect(sanitizeImportedTitle('1000026586.jpg')).toBe('');
    expect(sanitizeImportedTitle('msf:19367')).toBe('');
    expect(sanitizeImportedTitle('IMG_20261221_161022.JPG')).toBe('');
    expect(sanitizeImportedTitle('Screenshot_2026-12-25-12-05-45-12_com.tencent.mm.jpg')).toBe('');
    expect(sanitizeImportedTitle('mmexport1735123456789.jpg')).toBe('');
    expect(sanitizeImportedTitle('downloaded_wallpaper.png', 'downloaded_wallpaper.png')).toBe('');
    expect(sanitizeImportedTitle('川西秋色.jpg')).toBe('川西秋色');
    expect(sanitizeImportedTitle('川西秋色', 'IMG_9999.jpg')).toBe('川西秋色');

    // New imports default backNote.title to empty string instead of copying raw filename
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1]),
        width: 2304,
        height: 4096,
        palette: ['#3b82f6', '#f59e0b', '#1e293b'],
      }),
    });
    const imported = await repo.importOriginalPhoto({
      fileName: 'Screenshot_2026-12-25_com.app.png',
      mimeType: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(imported.backNote.title).toBe('');

    const refImported = await repo.importUriRefPhoto({
      photoId: 'photo_ref_clean',
      sourceUri: 'content://media/external/images/media/42',
      fileName: 'WeChat_Download_2026.jpg',
      mimeType: 'image/jpeg',
      byteSize: 2048,
      width: 1080,
      height: 1920,
      thumbPath: 'thumbs/photo_ref_clean.jpg',
      thumbByteSize: 512,
      exif: {},
      palette: ['#3b82f6', '#f59e0b', '#1e293b'],
    });
    expect(refImported.backNote.title).toBe('');
  });

  it('2. distributeMasonryColumns balances 4 photos across 2 columns without leaving column 1 empty', () => {
    const makePhoto = (id: string, w: number, h: number): PhotoItem =>
      ({
        id,
        width: w,
        height: h,
      }) as PhotoItem;

    const fourPhotos = [
      makePhoto('p1', 2304, 4096),
      makePhoto('p2', 2304, 4096),
      makePhoto('p3', 4096, 2304),
      makePhoto('p4', 2304, 4096),
    ];
    const [leftCol, rightCol] = distributeMasonryColumns(fourPhotos);
    expect(leftCol.length).toBeGreaterThanOrEqual(2);
    expect(rightCol.length).toBeGreaterThanOrEqual(2);
  });

  it('3. AmbientBackdrop uses lightweight single-surface gradient with zero oversized blur blob divs or SVG feTurbulence filters', () => {
    const { container } = render(<AmbientBackdrop palette={['#f59e0b', '#38bdf8', '#0f172a']} />);
    expect(container.querySelectorAll('.ambient-blob').length).toBe(0);
    expect(container.querySelectorAll('.ambient-grain').length).toBe(0);
    expect(container.querySelector('.ambient-root')).toBeTruthy();
  });

  it('4. ColorOS 17 side-back gesture guard covers full 30dp (32px) hardware inset measured on PLG110', () => {
    expect(EDGE_GUARD_PX).toBeGreaterThanOrEqual(32);
  });

  it('5. Root CSS never traps vertical touch scrolling on #root or body with overflow-x:hidden + overscroll-behavior-y:none', () => {
    const css = fs.readFileSync(path.resolve('src/styles/liquid-glass.css'), 'utf8');
    expect(css).not.toMatch(/html,\s*body,\s*#root\s*\{[^}]*overflow-x:\s*hidden/s);
    expect(css).not.toContain('overscroll-behavior-y: none');
    expect(css).toMatch(/#root\s*\{[^}]*overflow:\s*visible/s);
  });

  it('6. PhotoCard3D renders zero white translucent vertical side-edge strips (.photo-slab-edge-l/r) and zero glare haze at 0deg rest', () => {
    const sample: PhotoItem = {
      id: 'p3d',
      collectionNumber: 'NO.001',
      fileName: 'tree.jpg',
      mimeType: 'image/jpeg',
      byteSize: 4096,
      width: 2304,
      height: 4096,
      originalPath: 'originals/p3d.jpg',
      thumbPath: 'thumbs/p3d.jpg',
      importedAt: 1,
      exif: {},
      palette: ['#3b82f6', '#f59e0b', '#0f172a'],
      albumIds: [],
      rating: 5,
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
    };
    const { container } = render(
      <PhotoCard3D photo={sample} displayUrl="blob:test" rotationY={0} rotationX={0} />
    );
    expect(container.querySelector('.photo-slab-edge-l')).toBeNull();
    expect(container.querySelector('.photo-slab-edge-r')).toBeNull();
    const glare = container.querySelector('[data-testid="slab-glare"]') as HTMLElement;
    expect(glare).toBeTruthy();
    expect(Number(glare.style.opacity)).toBe(0);
  });
});
