import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlbumCurateGrid } from '../src/components/AlbumCurateGrid';
import { AlbumManagerModal } from '../src/components/AlbumManagerModal';
import { LuminaMotionRoot } from '../src/motion/spring';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import { LibraryRepository, queryPhotos } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import type { Album, PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

function makePhoto(id: string, albumIds: string[], importedAt: number): PhotoItem {
  return {
    id,
    collectionNumber: `NO.${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 1024 * 1024,
    width: 1200,
    height: 1600,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt,
    exif: {},
    palette: ['#f59e0b', '#38bdf8', '#0f172a'],
    albumIds,
    rating: 4,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: `Photo ${id}`,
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
}

describe('dnd-kit Curation Sorting (Albums & Curated Photo Order)', () => {
  it('persists reordered albums and curated album photoOrder, and applies photoOrder in queryPhotos', async () => {
    const repo = new LibraryRepository(createMemoryFsAdapter());
    const a1 = await repo.createAlbum('川西秋色');
    const a2 = await repo.createAlbum('街头夜雨');
    const a3 = await repo.createAlbum('海边日落');

    const reordered = await repo.reorderAlbums([a3.id, a1.id, a2.id]);
    expect(reordered.map((a) => a.name)).toEqual(['海边日落', '川西秋色', '街头夜雨']);
    expect(reordered.map((a) => a.order)).toEqual([0, 1, 2]);

    const updatedA1 = await repo.reorderAlbumPhotos(a1.id, ['p3', 'p1', 'p2']);
    expect(updatedA1.photoOrder).toEqual(['p3', 'p1', 'p2']);

    const photos = [
      makePhoto('p1', [a1.id], 100),
      makePhoto('p2', [a1.id], 200),
      makePhoto('p3', [a1.id], 300),
      makePhoto('p4', [a1.id], 400),
    ];

    const snap = await repo.loadSnapshot(true);
    const curated = queryPhotos(photos, { albumId: a1.id }, 'importedDesc', snap.albums);
    // p3, p1, p2 follow curated order; new photo p4 appends cleanly
    expect(curated.map((p) => p.id)).toEqual(['p3', 'p1', 'p2', 'p4']);

    // Explicit sortBy overrides curated order
    const byOldest = queryPhotos(photos, { albumId: a1.id, sortBy: 'importedAsc' }, 'importedDesc', snap.albums);
    expect(byOldest.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('renders drag handles in AlbumManagerModal when multiple albums exist', () => {
    const albums: Album[] = [
      { id: 'a1', name: '影集一', description: '', createdAt: 1, order: 0 },
      { id: 'a2', name: '影集二', description: '', createdAt: 2, order: 1 },
    ];
    render(
      <LuminaMotionRoot>
        <AlbumManagerModal
          open={true}
          albums={albums}
          photos={[]}
          onClose={() => undefined}
          onCreateAlbum={async () => albums[0]}
          onDeleteAlbum={async () => undefined}
          onReorderAlbums={async () => undefined}
          onSelectAlbum={() => undefined}
        />
      </LuminaMotionRoot>
    );

    expect(screen.getByLabelText('拖动排序 影集一')).toBeTruthy();
    expect(screen.getByLabelText('拖动排序 影集二')).toBeTruthy();
  });

  it('renders AlbumCurateGrid with sequential 01/02 badges and completion button', () => {
    const onDone = vi.fn();
    const photos = [makePhoto('p1', ['a1'], 1), makePhoto('p2', ['a1'], 2)];
    render(
      <AlbumCurateGrid
        albumName="川西秋色"
        photos={photos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        onReorder={() => undefined}
        onDone={onDone}
      />
    );

    expect(screen.getByText('01')).toBeTruthy();
    expect(screen.getByText('02')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /完成/ }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
