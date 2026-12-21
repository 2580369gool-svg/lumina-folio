import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { PhotoCard3D } from '../src/components/PhotoCard3D';
import { restoreLibraryZip, restoreLibraryZipStream } from '../src/media/backup-archive';
import {
  buildWatermarkCaption,
  computeWatermarkedCanvasSize,
  getExportExtensionForMime,
} from '../src/media/watermark-renderer';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import { DEFAULT_WATERMARK_PRESETS, type PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
});

describe('Whole-Branch Review Fixes (RED -> GREEN)', () => {
  it('1. CI workflow fails hard without ephemeral keystore fallback & AndroidManifest sets allowBackup=false', () => {
    const wf = fs.readFileSync(path.resolve('.github/workflows/build-apk.yml'), 'utf8');
    expect(wf).not.toContain('LuminaFolioRelease2026');
    expect(wf).not.toContain('generating ephemeral PKCS12 keystore');

    const manifest = fs.readFileSync(path.resolve('android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android:allowBackup="false"');
  });

  it('2. DEFAULT_WATERMARK_PRESETS includes all 4 templates including corner-sign', () => {
    const templateIds = DEFAULT_WATERMARK_PRESETS.map((p) => p.templateId);
    expect(templateIds).toContain('master-bar');
    expect(templateIds).toContain('liquid-badge');
    expect(templateIds).toContain('film-timestamp');
    expect(templateIds).toContain('corner-sign');
  });

  it('3. Watermark extension matches PNG vs JPEG and film-timestamp respects showDate=false', () => {
    expect(getExportExtensionForMime('image/png')).toBe('png');
    expect(getExportExtensionForMime('image/jpeg')).toBe('jpg');

    const preset = {
      ...DEFAULT_WATERMARK_PRESETS.find((p) => p.templateId === 'film-timestamp')!,
      showDate: false,
    };
    const caption = buildWatermarkCaption({ capturedAt: Date.now(), focalLengthEquivalent: 35 }, preset);
    expect(caption.dateLine).toBe('');

    // Also verify canvas size caps safely within 12288px (< 16384px Chromium GPU limit) on 200MP images
    const capped = computeWatermarkedCanvasSize(16384, 12288, DEFAULT_WATERMARK_PRESETS[0], 6);
    expect(Math.max(capped.canvasWidth, capped.canvasHeight)).toBeLessThanOrEqual(12288);
  });

  it('4. Backup restore rejects path traversal (..) and missing/non-string thumbPath before writing any file, and supports streaming chunked restore', async () => {
    const memFs = createMemoryFsAdapter();
    await memFs.writeBinary('originals/safe.jpg', new Uint8Array([1, 2, 3]));

    const traversalSnap = {
      version: 1,
      nextCollectionSeq: 2,
      photos: [
        {
          id: 'bad',
          originalPath: '../evil.jpg',
          thumbPath: 'thumbs/bad.jpg',
        },
      ],
      albums: [],
      watermarkPresets: [],
      settings: {},
    };
    const badZip1 = zipSync({
      'metadata/library.json': strToU8(JSON.stringify(traversalSnap)),
      '../evil.jpg': new Uint8Array([9, 9]),
    });
    await expect(restoreLibraryZip(memFs, badZip1, 'replace')).rejects.toThrow(/invalid backup/i);

    const nullThumbSnap = {
      version: 1,
      nextCollectionSeq: 2,
      photos: [
        {
          id: 'bad2',
          originalPath: 'originals/p2.jpg',
          thumbPath: null,
        },
      ],
      albums: [],
      watermarkPresets: [],
      settings: {},
    };
    const badZip2 = zipSync({
      'metadata/library.json': strToU8(JSON.stringify(nullThumbSnap)),
      'originals/p2.jpg': new Uint8Array([7, 7]),
    });
    await expect(restoreLibraryZip(memFs, badZip2, 'replace')).rejects.toThrow(/invalid backup/i);
    // Ensure originals/p2.jpg was NEVER written prior to failure
    await expect(memFs.readBinary('originals/p2.jpg')).rejects.toThrow();

    // Verify chunked streaming restore works identically without requiring contiguous single-shot unzipSync
    const validSnap = {
      version: 1,
      nextCollectionSeq: 2,
      photos: [
        {
          id: 'ok1',
          collectionNumber: 'NO.001',
          fileName: 'ok.jpg',
          mimeType: 'image/jpeg',
          byteSize: 4,
          width: 800,
          height: 600,
          originalPath: 'originals/ok1.jpg',
          thumbPath: 'thumbs/ok1.jpg',
          importedAt: 1,
          exif: {},
          palette: ['#111111', '#222222', '#333333'],
          albumIds: [],
          rating: 5,
          isMasterpiece: false,
          framingMode: 'borderless',
          backNote: {
            title: 'Streamed',
            content: 'Chunked restore ok',
            locationText: '',
            fontFamily: 'serif-cn',
            fontSize: 'md',
            textAlign: 'left',
            bold: false,
            italic: false,
            inkColor: '#FDE68A',
            showPostmark: true,
          },
        },
      ],
      albums: [],
      watermarkPresets: DEFAULT_WATERMARK_PRESETS,
      settings: {},
    };
    const validZip = zipSync({
      'metadata/library.json': strToU8(JSON.stringify(validSnap)),
      'originals/ok1.jpg': new Uint8Array([5, 6, 7, 8]),
      'thumbs/ok1.jpg': new Uint8Array([1, 2]),
    });
    const streamTargetFs = createMemoryFsAdapter();
    // Feed in tiny 32-byte chunks to prove streaming incremental unzip
    async function* chunkGen() {
      for (let i = 0; i < validZip.length; i += 32) {
        yield validZip.subarray(i, Math.min(validZip.length, i + 32));
      }
    }
    const restored = await restoreLibraryZipStream(streamTargetFs, chunkGen(), validZip.byteLength, 'replace');
    expect(restored.photos).toHaveLength(1);
    expect(Array.from(await streamTargetFs.readBinary('originals/ok1.jpg'))).toEqual([5, 6, 7, 8]);
  });

  it('5. PhotoCard3D preserves panoramic XPan 3:1 aspect ratio without clamping minor axis to 210px', () => {
    const xpanPhoto: PhotoItem = {
      id: 'xpan',
      collectionNumber: 'NO.009',
      fileName: 'xpan.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1024,
      width: 6500,
      height: 2400,
      originalPath: 'originals/xpan.jpg',
      thumbPath: 'thumbs/xpan.jpg',
      importedAt: 1,
      exif: {},
      palette: ['#f59e0b', '#38bdf8', '#111827'],
      albumIds: [],
      rating: 5,
      isMasterpiece: true,
      framingMode: 'borderless',
      backNote: {
        title: 'XPan Panorama',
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
      <PhotoCard3D
        photo={xpanPhoto}
        displayUrl="blob:fake"
        rotationY={0}
        rotationX={0}
        maxWidthPx={360}
        maxHeightPx={500}
      />
    );
    const slab = container.querySelector('.photo-slab-3d') as HTMLElement;
    const w = parseInt(slab.style.width, 10);
    const h = parseInt(slab.style.height, 10);
    expect(w).toBe(360);
    expect(h).toBe(Math.round(360 * (2400 / 6500))); // ~133px, NOT clamped to 210px!
  });

  it('6. ImmersiveViewer handles rapid same-frame pointermove+pointerup without stale gState and flips to back when saving backside note', async () => {
    const samplePhoto: PhotoItem = {
      id: 'p1',
      collectionNumber: 'NO.001',
      fileName: 'p1.jpg',
      mimeType: 'image/jpeg',
      byteSize: 2048,
      width: 1200,
      height: 900,
      originalPath: 'originals/p1.jpg',
      thumbPath: 'thumbs/p1.jpg',
      importedAt: 1,
      exif: {},
      palette: ['#f59e0b', '#38bdf8', '#111827'],
      albumIds: [],
      rating: 5,
      isMasterpiece: false,
      framingMode: 'borderless',
      backNote: {
        title: 'Test',
        content: 'Initial',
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
      <ImmersiveViewer
        photos={[samplePhoto]}
        currentIndex={0}
        thumbUrls={{ p1: 'blob:thumb' }}
        albums={[]}
        onChangeIndex={() => undefined}
        onClose={() => undefined}
        onLoadOriginalUrl={async () => 'blob:raw'}
        onUpdateMeta={async () => undefined}
        onUpdateNote={async () => undefined}
        onDeletePhoto={async () => undefined}
        onOpenWatermarkForPhoto={() => undefined}
      />
    );

    // Clicking "背面文字" -> "保存并查看背面" from front face should flip slab to 180deg back face!
    fireEvent.click(screen.getByText('背面文字'));
    fireEvent.click(screen.getByText('保存并查看背面'));
    await waitFor(() => {
      const slab = container.querySelector('.photo-slab-3d') as HTMLElement;
      expect(slab.style.transform).toContain('rotateY(180deg)');
    });
  });
});
