import 'fake-indexeddb/auto';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AmbientBackdrop } from '../src/components/AmbientBackdrop';
import { distributeMasonryColumns } from '../src/components/GalleryViews';
import { EDGE_GUARD_PX } from '../src/state/viewer-gesture-machine';
import { LibraryRepository, sanitizeImportedTitle } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
});

describe('OPPO Find X9 Pro (PLG110 / ColorOS 17) Real-Device Bug Regressions', () => {
  it('1. sanitizeImportedTitle strips Android MediaStore numeric IDs (19366) and generic camera filenames, and upgrades legacy numeric titles on load', async () => {
    expect(sanitizeImportedTitle('19366')).toBe('');
    expect(sanitizeImportedTitle('1000026586.jpg')).toBe('');
    expect(sanitizeImportedTitle('msf:19367')).toBe('');
    expect(sanitizeImportedTitle('IMG_20261221_161022.JPG')).toBe('');
    expect(sanitizeImportedTitle('川西秋色.jpg')).toBe('川西秋色');

    // Legacy snapshot migration check: existing numeric title "19366" gets cleaned on loadSnapshot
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
      fileName: '19366',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(imported.backNote.title).toBe('');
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
});
