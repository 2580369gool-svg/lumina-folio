import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsBackupModal } from '../src/components/SettingsBackupModal';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';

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

  it('renders Permission Center, 4-level Haptics selector, and 3-way Theme switcher in SettingsPageView as a scrollable top-level page', async () => {
    const snap = createEmptyLibrarySnapshot();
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

    fireEvent.click(screen.getByText('晨雾冰晶'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ themeMode: 'light' });

    fireEvent.click(screen.getByText('强劲'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ hapticLevel: 'strong' });
  });
});
