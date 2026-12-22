import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLibraryZip, restoreLibraryZip } from '../src/media/backup-archive';
import { extractMotionPhotoVideo, pairLivePhotoBatch } from '../src/media/motion-photo';
import { getEffectivePhotoCoordinates, LibraryRepository, sortPhotos } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('v2 Core Media: OPPO Motion Photo, 7-Way Sort, Manual Coordinates & Live Backup', () => {
  it('extracts valid OPPO/GCamera XMP Motion Photo trailing MP4 while keeping original bytes untouched, and rejects bogus offsets', () => {
    const mp4Tail = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ....ftyp
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, // mp42....
      0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x32, // isommp42
    ]);
    const xmpHeader = strToU8(
      `\xFF\xD8\xFF\xE1<x:xmpmeta xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" GCamera:MotionPhoto="1" GCamera:MicroVideoOffset="${mp4Tail.byteLength}"/>\xFF\xD9`
    );
    const combined = new Uint8Array(xmpHeader.byteLength + mp4Tail.byteLength);
    combined.set(xmpHeader, 0);
    combined.set(mp4Tail, xmpHeader.byteLength);

    const extracted = extractMotionPhotoVideo(combined);
    expect(extracted).not.toBeNull();
    expect(extracted!.mimeType).toBe('video/mp4');
    expect(Array.from(extracted!.videoBytes)).toEqual(Array.from(mp4Tail));

    // Also test Container:Directory Item:Semantic="MotionPhoto" Item:Length="..." (Android 14~17 / ColorOS 17 Camera V2 format)
    const xmpV2Header = strToU8(
      `\xFF\xD8\xFF\xE1<Container:Item Item:Mime="video/mp4" Item:Semantic="MotionPhoto" Item:Length="${mp4Tail.byteLength}"/>\xFF\xD9`
    );
    const combinedV2 = new Uint8Array(xmpV2Header.byteLength + mp4Tail.byteLength);
    combinedV2.set(xmpV2Header, 0);
    combinedV2.set(mp4Tail, xmpV2Header.byteLength);
    const extractedV2 = extractMotionPhotoVideo(combinedV2);
    expect(extractedV2).not.toBeNull();
    expect(Array.from(extractedV2!.videoBytes)).toEqual(Array.from(mp4Tail));

    // Review Focus #1: bogus offset larger than file or pointing to non-ftyp garbage returns null safely
    const bogus = strToU8('\xFF\xD8GCamera:MicroVideoOffset="999999"\xFF\xD9not_an_mp4_stream');
    expect(extractMotionPhotoVideo(bogus)).toBeNull();
    const bogusNonMp4 = strToU8('\xFF\xD8GCamera:MicroVideoOffset="10"\xFF\xD90123456789');
    expect(extractMotionPhotoVideo(bogusNonMp4)).toBeNull();
  });

  it('pairs IMG_001.jpg + IMG_001.mp4 in multi-file selection and archives both 1:1 original + live video through ZIP backup/restore', async () => {
    const imgFile = new File([new Uint8Array([1, 2, 3])], 'OPPO_20261222.jpg', { type: 'image/jpeg' });
    const vidFile = new File([new Uint8Array([9, 8, 7, 6])], 'OPPO_20261222.mp4', { type: 'video/mp4' });
    const paired = pairLivePhotoBatch([vidFile, imgFile]);
    expect(paired).toHaveLength(1);
    expect(paired[0].imageFile.name).toBe('OPPO_20261222.jpg');
    expect(paired[0].videoFile?.name).toBe('OPPO_20261222.mp4');

    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1]),
        width: 4096,
        height: 3072,
        palette: ['#f59e0b', '#38bdf8', '#0f172a'],
      }),
    });
    const item = await repo.importOriginalPhoto({
      fileName: 'OPPO_20261222.jpg',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([1, 2, 3]),
      liveVideoBytes: new Uint8Array([9, 8, 7, 6]),
      liveMimeType: 'video/mp4',
    });
    expect(item.isLivePhoto).toBe(true);
    expect(item.liveVideoPath).toMatch(/^live\/photo_.*\.mp4$/);

    // Manual coordinate tagging without altering original photo bytes
    const updated = await repo.updatePhotoMeta(item.id, {
      manualLocation: { latitude: 30.6586, longitude: 104.0648, label: '成都太古里' },
    });
    expect(getEffectivePhotoCoordinates(updated)).toEqual({
      latitude: 30.6586,
      longitude: 104.0648,
      isManual: true,
    });
    expect(Array.from(await fs.readBinary(item.originalPath))).toEqual([1, 2, 3]);

    // Backup & restore roundtrip preserves liveVideoPath bytes
    const snap = await repo.loadSnapshot(true);
    const zipBytes = await exportLibraryZip(fs, snap);
    const targetFs = createMemoryFsAdapter();
    const restored = await restoreLibraryZip(targetFs, zipBytes, 'replace');
    expect(restored.photos[0].isLivePhoto).toBe(true);
    expect(Array.from(await targetFs.readBinary(restored.photos[0].liveVideoPath!))).toEqual([9, 8, 7, 6]);

    // Review Focus #2: traversal in liveVideoPath rejected before writing
    const evilSnap = structuredClone(snap);
    evilSnap.photos[0].liveVideoPath = '../evil.mp4';
    const evilZip = zipSync({
      'metadata/library.json': strToU8(JSON.stringify(evilSnap)),
      [snap.photos[0].originalPath]: new Uint8Array([1]),
      [snap.photos[0].thumbPath]: new Uint8Array([1]),
      '../evil.mp4': new Uint8Array([6]),
    });
    await expect(restoreLibraryZip(targetFs, evilZip, 'replace')).rejects.toThrow(/invalid backup/i);
  });

  it('sorts photos accurately across all 7 sort modes', () => {
    const pA: any = { id: 'a', importedAt: 100, capturedAt: 500, rating: 3, isMasterpiece: false, byteSize: 5000, exif: { focalLengthEquivalent: 85 } };
    const pB: any = { id: 'b', importedAt: 300, capturedAt: 200, rating: 5, isMasterpiece: true, byteSize: 1000, exif: { focalLengthEquivalent: 23 } };
    const pC: any = { id: 'c', importedAt: 200, capturedAt: 350, rating: 5, isMasterpiece: false, byteSize: 9000, exif: { focalLengthEquivalent: 47 } };

    expect(sortPhotos([pA, pB, pC], 'importedDesc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'importedAsc').map((p) => p.id)).toEqual(['a', 'c', 'b']);
    expect(sortPhotos([pA, pB, pC], 'capturedDesc').map((p) => p.id)).toEqual(['a', 'c', 'b']);
    expect(sortPhotos([pA, pB, pC], 'capturedAsc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'ratingDesc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'sizeDesc').map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(sortPhotos([pA, pB, pC], 'focalAsc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
  });
});
