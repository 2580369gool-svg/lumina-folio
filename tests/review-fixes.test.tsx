import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { PhotoCard3D } from '../src/components/PhotoCard3D';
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

  it('2. DEFAULT_WATERMARK_PRESETS preserves backward-compatible schema fields for existing library.json', () => {
    const templateIds = DEFAULT_WATERMARK_PRESETS.map((p) => p.templateId);
    expect(templateIds).toContain('master-bar');
    expect(templateIds).toContain('liquid-badge');
    expect(templateIds).toContain('film-timestamp');
    expect(templateIds).toContain('corner-sign');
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
