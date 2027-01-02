import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsBackupModal } from '../src/components/SettingsBackupModal';
import { generateCuratedSampleArtworks } from '../src/media/sample-artworks';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';
import { DEFAULT_APP_SETTINGS } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

describe('v2 Native Permissions, Haptics & Theme Settings', () => {
  it('declares CAMERA, READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_VISUAL_USER_SELECTED & ACCESS_MEDIA_LOCATION in AndroidManifest and registers LuminaMediaPlugin', () => {
    const manifest = fs.readFileSync(path.resolve('android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android.permission.CAMERA');
    expect(manifest).toContain('android.permission.READ_MEDIA_IMAGES');
    expect(manifest).toContain('android.permission.READ_MEDIA_VIDEO');
    expect(manifest).toContain('android.permission.READ_MEDIA_VISUAL_USER_SELECTED');
    expect(manifest).toContain('android.permission.ACCESS_MEDIA_LOCATION');

    const mainAct = fs.readFileSync(
      path.resolve('android/app/src/main/java/com/luminafolio/gallery/MainActivity.java'),
      'utf8'
    );
    expect(mainAct).toContain('registerPlugin(LuminaMediaPlugin.class)');
  });

  it('defaults new installs to light mode, renders 5 curated non-OPPO sample artworks, and omits Appearance from SettingsPageView', async () => {
    expect(DEFAULT_APP_SETTINGS.themeMode).toBe('light');

    for (let i = 1; i <= 5; i += 1) {
      const sampleFile = path.resolve(`public/samples/sample-0${i}.jpg`);
      expect(fs.existsSync(sampleFile)).toBe(true);
      expect(fs.statSync(sampleFile).size).toBeGreaterThan(50 * 1024);
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rel = String(input).replace(/^\/+/, '');
      const buf = fs.readFileSync(path.resolve('public', rel));
      return new Response(buf, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    });

    let samples: Awaited<ReturnType<typeof generateCuratedSampleArtworks>>;
    try {
      samples = await generateCuratedSampleArtworks();
    } finally {
      fetchSpy.mockRestore();
    }
    expect(samples).toHaveLength(5);
    for (const sample of samples) {
      expect(sample.isSample).toBe(true);
      expect(sample.bytes.byteLength).toBeGreaterThan(50 * 1024);
      expect(sample.fileName.toUpperCase()).not.toContain('OPPO');
      expect((sample.exifOverride?.model || '').toUpperCase()).not.toContain('OPPO');
    }

    const snap = createEmptyLibrarySnapshot();
    expect(snap.settings.themeMode).toBe('light');
    const onUpdateSettings = vi.fn(async (patch) => ({ ...snap.settings, ...patch }));

    const { container } = render(
      <SettingsBackupModal
        open={true}
        snapshot={snap}
        storageStats={{
          totalCount: 0,
          localCopyCount: 0,
          uriRefCount: 0,
          appOccupiedBytes: 0,
          savedBytes: 0,
        }}
        onClose={() => undefined}
        onUpdateSettings={onUpdateSettings}
        onNotify={() => undefined}
      />
    );

    expect(container.querySelector('.modal-overlay')).toBeNull();
    expect(screen.getByLabelText('设置页面')).toBeTruthy();
    expect(document.documentElement.style.overflow).toBe('');
    expect(await screen.findByText(/相册与相机权限/)).toBeTruthy();

    // Appearance controls are removed from Settings (only main header toggles dark/light)
    expect(screen.queryByText('暗夜黑曜')).toBeNull();
    expect(screen.queryByText('晨雾冰晶')).toBeNull();
    expect(screen.queryByText('跟随系统')).toBeNull();

    fireEvent.click(screen.getByText('强劲'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ hapticLevel: 'strong' });

    fireEvent.click(screen.getByLabelText('自动弹出拍摄感受弹窗开关'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ autoPopupFeelingOnImport: false });
  });
});
