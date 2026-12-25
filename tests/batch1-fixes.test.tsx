import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateModal } from '../src/components/AppUpdateModal';
import { DeviceAlbumPickerModal } from '../src/components/DeviceAlbumPickerModal';
import { GalleryHeader } from '../src/components/GalleryHeader';
import { luminaMediaBridge, type DeviceMediaEntry } from '../src/native/lumina-media';
import {
  checkForAppUpdate,
  compareVersions,
  parseLatestReleasePayload,
} from '../src/state/app-updater';
import {
  getScrollLockCount,
  installNonInputSelectionGuard,
  resetScrollLockForTests,
} from '../src/state/scroll-lock';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

describe('Batch 1: Custom Liquid Glass Sort Sheet (No Native <select>)', () => {
  it('renders custom liquid-glass sort sheet instead of native <select> and locks scroll', () => {
    const onFilterChange = vi.fn();
    const snap = createEmptyLibrarySnapshot();

    const { container } = render(
      <GalleryHeader
        settings={snap.settings}
        photoCount={5}
        activeTab="gallery"
        onTabChange={vi.fn()}
        viewMode="masonry"
        onViewModeChange={vi.fn()}
        filter={{ sortBy: 'importedDesc' }}
        onFilterChange={onFilterChange}
        facets={{ focalLengths: ['23mm'], cameras: [], masterpieceCount: 1 }}
        albums={[]}
        onStartSlideshow={vi.fn()}
        onOpenAlbumManager={vi.fn()}
      />
    );

    expect(container.querySelector('select')).toBeNull();

    const trigger = screen.getByRole('button', { name: '照片排序方式' });
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog', { name: '选择照片排序方式' })).toBeTruthy();
    expect(getScrollLockCount()).toBe(1);

    fireEvent.click(screen.getByRole('option', { name: '拍摄：最新' }));
    expect(onFilterChange).toHaveBeenCalledWith({ sortBy: 'capturedDesc' });
    expect(screen.queryByRole('dialog', { name: '选择照片排序方式' })).toBeNull();
    expect(getScrollLockCount()).toBe(0);
  });
});

describe('Batch 1: scroll-lock Text node compatibility', () => {
  it('allows selection on Text nodes inside .selectable-text while blocking non-editable Text nodes', () => {
    const teardown = installNonInputSelectionGuard(document);
    try {
      const selectable = document.createElement('p');
      selectable.className = 'selectable-text';
      const selectableText = document.createTextNode('可复制参数');
      selectable.appendChild(selectableText);

      const plain = document.createElement('span');
      const plainText = document.createTextNode('普通界面文字');
      plain.appendChild(plainText);

      document.body.appendChild(selectable);
      document.body.appendChild(plain);

      const evAllow = new Event('selectstart', { cancelable: true, bubbles: true });
      selectableText.dispatchEvent(evAllow);
      expect(evAllow.defaultPrevented).toBe(false);

      const evBlock = new Event('selectstart', { cancelable: true, bubbles: true });
      plainText.dispatchEvent(evBlock);
      expect(evBlock.defaultPrevented).toBe(true);

      selectable.remove();
      plain.remove();
    } finally {
      teardown();
    }
  });
});

describe('Batch 1: In-app GitHub Releases updater & modal', () => {
  it('compares semver strings with or without leading v prefix', () => {
    expect(compareVersions('v2.0.1', '2.0.0')).toBe(1);
    expect(compareVersions('2.0.0', 'v2.0.0')).toBe(0);
    expect(compareVersions('v1.9.9', '2.0.0')).toBe(-1);
    expect(compareVersions('v2.10.0', 'v2.2.9')).toBe(1);
  });

  it('parses latest release APK asset and detects update availability', async () => {
    const payload = {
      tag_name: 'v2.0.1',
      body: '1. 修复原生下拉框\n2. 新增应用内更新',
      html_url: 'https://github.com/2580369gool-svg/lumina-folio/releases/tag/v2.0.1',
      assets: [
        {
          name: 'lumina-folio-v2.0.1-arm64.apk',
          browser_download_url:
            'https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.1/lumina-folio-v2.0.1-arm64.apk',
          size: 28500000,
        },
      ],
    };

    const parsed = parseLatestReleasePayload(payload);
    expect(parsed?.version).toBe('2.0.1');
    expect(parsed?.apkUrl).toContain('.apk');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => payload,
    }) as unknown as typeof fetch;

    const available = await checkForAppUpdate({ currentVersion: '2.0.0', fetchImpl: mockFetch });
    expect(available.status).toBe('update-available');

    const upToDate = await checkForAppUpdate({ currentVersion: '2.0.1', fetchImpl: mockFetch });
    expect(upToDate.status).toBe('up-to-date');

    const failFetch = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    const errored = await checkForAppUpdate({ currentVersion: '2.0.0', fetchImpl: failFetch });
    expect(errored.status).toBe('error');
  });

  it('renders AppUpdateModal with scroll lock and action callbacks', () => {
    const onUpdateNow = vi.fn();
    const onClose = vi.fn();

    render(
      <AppUpdateModal
        open={true}
        currentVersion="2.0.0"
        release={{
          tagName: 'v2.0.1',
          version: '2.0.1',
          releaseNotes: '修复排序白底弹窗与多项细节',
          apkUrl: 'https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.1/app.apk',
          apkName: 'app.apk',
          apkSize: 28 * 1024 * 1024,
          htmlUrl: '',
        }}
        downloading={false}
        downloadProgress={0}
        onUpdateNow={onUpdateNow}
        onClose={onClose}
      />
    );

    expect(getScrollLockCount()).toBe(1);
    expect(screen.getByText(/发现新版本 v2.0.1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '立即更新' }));
    expect(onUpdateNow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '稍后再说' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('DeviceAlbumPickerModal: Pagination across entire device library', () => {
  it('loads subsequent pages via offset and shows total photo count instead of capping at 90', async () => {
    const makeEntry = (i: number): DeviceMediaEntry => ({
      id: `m-${i}`,
      contentUri: `content://media/external/images/media/${i}`,
      displayName: `IMG_${i}.jpg`,
      mimeType: 'image/jpeg',
      byteSize: 2 * 1024 * 1024,
      width: 4000,
      height: 3000,
      capturedAt: 1700000000000 - i * 1000,
      bucketName: 'Camera',
      thumbnailDataUrl: 'data:image/jpeg;base64,AA==',
    });

    const page1 = Array.from({ length: 60 }, (_, i) => makeEntry(i + 1));
    const page2 = Array.from({ length: 45 }, (_, i) => makeEntry(i + 61));

    const permSpy = vi.spyOn(luminaMediaBridge, 'getPermissionsStatus').mockResolvedValue({
      photos: 'all',
      mediaLocation: true,
      camera: true,
      photosPermanentlyDenied: false,
      cameraPermanentlyDenied: false,
      isNative: true,
    });
    const listSpy = vi
      .spyOn(luminaMediaBridge, 'listDevicePhotos')
      .mockResolvedValueOnce({ items: page1, buckets: ['Camera'], totalCount: 105, hasMore: true })
      .mockResolvedValueOnce({ items: page2, buckets: [], totalCount: 105, hasMore: false });

    try {
      render(
        <DeviceAlbumPickerModal
          open={true}
          onClose={vi.fn()}
          onImportEntries={vi.fn(async () => undefined)}
          onFallbackSystemPicker={vi.fn()}
        />
      );

      const loadMoreBtn = await screen.findByRole('button', { name: /加载更多（已显示 60 \/ 共 105 张）/ });
      fireEvent.click(loadMoreBtn);

      await waitFor(() => {
        expect(screen.getByText('已显示全部 105 张照片')).toBeTruthy();
      });
      expect(listSpy).toHaveBeenNthCalledWith(2, { limit: 60, offset: 60, bucketName: '' });
    } finally {
      permSpy.mockRestore();
      listSpy.mockRestore();
    }
  });
});
