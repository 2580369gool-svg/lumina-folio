import { describe, expect, it } from 'vitest';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import { aggregateFacets, LibraryRepository, queryPhotos } from '../src/storage/library-repo';

describe('LibraryRepository & facet filtering', () => {
  it('stores original bytes 1:1 untouched and persists metadata to metadata/library.json', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1, 2, 3]),
        width: 8192,
        height: 6144,
        palette: ['#f59e0b', '#38bdf8', '#1e293b'],
      }),
    });
    const rawBytes = new Uint8Array([10, 20, 30, 40, 50, 60]);
    const item = await repo.importOriginalPhoto({
      fileName: 'DSC001.JPG',
      mimeType: 'image/jpeg',
      bytes: rawBytes,
    });

    const savedOriginal = await fs.readBinary(item.originalPath);
    expect(Array.from(savedOriginal)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(item.byteSize).toBe(6);
    expect(item.collectionNumber).toBe('NO.001');

    const persisted = await fs.readJson<any>('metadata/library.json');
    expect(persisted.photos).toHaveLength(1);
    expect(persisted.photos[0].id).toBe(item.id);
  });

  it('deleting an album unassigns photos without deleting originals, while deleting a photo purges both original and thumbnail blobs', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([9, 9]),
        width: 1000,
        height: 800,
        palette: ['#111111', '#222222', '#333333'],
      }),
    });
    const album = await repo.createAlbum('川西秋色');
    const photo = await repo.importOriginalPhoto({
      fileName: 'snow.jpg',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([7, 8, 9]),
      albumIds: [album.id],
    });

    await repo.deleteAlbum(album.id);
    const snapAfterAlbumDel = await repo.loadSnapshot();
    expect(snapAfterAlbumDel.photos[0].albumIds).toEqual([]);
    expect(Array.from(await fs.readBinary(photo.originalPath))).toEqual([7, 8, 9]);

    await repo.deletePhoto(photo.id);
    await expect(fs.readBinary(photo.originalPath)).rejects.toThrow();
    await expect(fs.readBinary(photo.thumbPath)).rejects.toThrow();
  });

  it('aggregates focal lengths & filters by focal length, album, and masterpiece flag', () => {
    const mockPhotos: any[] = [
      {
        id: '1',
        albumIds: ['a1'],
        isMasterpiece: true,
        rating: 5,
        exif: { focalLengthEquivalent: 35, model: 'OPPO Find X9 Pro' },
        importedAt: 2,
        backNote: { title: '金山', content: '', locationText: '' },
      },
      {
        id: '2',
        albumIds: [],
        isMasterpiece: false,
        rating: 3,
        exif: { focalLengthEquivalent: 85, model: 'OPPO Find X9 Pro' },
        importedAt: 1,
        backNote: { title: '街头', content: '', locationText: '' },
      },
    ];
    const facets = aggregateFacets(mockPhotos);
    expect(facets.focalLengths).toEqual(['35mm', '85mm']);
    expect(facets.cameras).toEqual(['OPPO Find X9 Pro']);
    expect(facets.masterpieceCount).toBe(1);
    expect(queryPhotos(mockPhotos, { focalLength: '35mm', onlyMasterpiece: true }).map((p) => p.id)).toEqual(['1']);
  });
});
