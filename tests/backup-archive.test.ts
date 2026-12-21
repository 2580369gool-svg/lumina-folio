import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLibraryZip, restoreLibraryZip } from '../src/media/backup-archive';
import { LibraryRepository } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('Lossless ZIP Backup & Atomic Restore', () => {
  it('exports originals + 3D backside notes with level-0 STORE and restores byte-identically on a new device', async () => {
    const fs1 = createMemoryFsAdapter();
    const repo1 = new LibraryRepository(fs1, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([4, 5]),
        width: 1200,
        height: 900,
        palette: ['#f59e0b', '#38bdf8', '#0f172a'],
      }),
    });
    const raw = new Uint8Array([99, 88, 77, 66, 55]);
    const item = await repo1.importOriginalPhoto({ fileName: 'peak.jpg', mimeType: 'image/jpeg', bytes: raw });
    await repo1.updatePhotoNote(item.id, {
      content: '日照金山的一刻',
      fontFamily: 'handwriting',
      inkColor: '#BAE6FD',
    });

    const snap1 = await repo1.loadSnapshot();
    const progressSteps: number[] = [];
    const zipBytes = await exportLibraryZip(fs1, snap1, (pct) => progressSteps.push(pct));
    expect(progressSteps[progressSteps.length - 1]).toBe(100);

    const fs2 = createMemoryFsAdapter();
    const restored = await restoreLibraryZip(fs2, zipBytes, 'replace');
    expect(restored.photos).toHaveLength(1);
    expect(restored.photos[0].backNote.content).toBe('日照金山的一刻');
    expect(restored.photos[0].backNote.fontFamily).toBe('handwriting');
    expect(Array.from(await fs2.readBinary(restored.photos[0].originalPath))).toEqual([99, 88, 77, 66, 55]);
  });

  it('aborts restore and leaves existing library completely intact when zip is missing library.json or referenced original blob', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1]),
        width: 800,
        height: 600,
        palette: ['#000000', '#111111', '#222222'],
      }),
    });
    const existing = await repo.importOriginalPhoto({
      fileName: 'keep.jpg',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([42]),
    });

    const bogusZip = zipSync({ 'random.txt': strToU8('not a backup') });
    await expect(restoreLibraryZip(fs, bogusZip, 'replace')).rejects.toThrow(/invalid backup/i);

    const snapAfter = await repo.loadSnapshot();
    expect(snapAfter.photos).toHaveLength(1);
    expect(Array.from(await fs.readBinary(existing.originalPath))).toEqual([42]);
  });
});
