import fs from 'node:fs';
import path from 'node:path';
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
  parseReleaseNotes,
} from '../src/state/app-updater';
import { buildApkDownloadCandidates } from '../src/state/update-sources';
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

  it('falls back sequentially across multiple update API sources when earlier mirrors fail or return HTML', async () => {
    const validPayload = {
      tag_name: 'v2.0.3',
      body: '多源降级验证',
      html_url: 'https://github.com/2580369gool-svg/lumina-folio/releases/tag/v2.0.3',
      assets: [
        {
          name: 'app-v2.0.3.apk',
          browser_download_url:
            'https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.3/app-v2.0.3.apk',
          size: 28_500_000,
        },
      ],
    };

    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'AbortError' }))
      .mockResolvedValueOnce({ ok: false, status: 502 })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ error: 'not a release' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => validPayload }) as unknown as typeof fetch;

    const res = await checkForAppUpdate({
      currentVersion: '2.0.2',
      fetchImpl: mockFetch,
      apiSources: [
        'https://mirror1.example.com/api',
        'https://mirror2.example.com/api',
        'https://mirror3.example.com/api',
        'https://api.github.com/repos/2580369gool-svg/lumina-folio/releases/latest',
      ],
    });

    expect(mockFetch).toHaveBeenCalledTimes(4);
    expect(res.status).toBe('update-available');
    if (res.status === 'update-available') {
      expect(res.release.version).toBe('2.0.3');
      expect(res.release.candidateApkUrls[res.release.candidateApkUrls.length - 1]).toBe(
        res.release.apkUrl
      );
      expect(res.release.candidateApkUrls.length).toBeGreaterThan(1);
    }

    // Non-GitHub custom OSS direct links should not be prefixed with GitHub proxies
    const ossUrl = 'https://cdn.example.com/releases/lumina-v2.0.3.apk';
    expect(buildApkDownloadCandidates(ossUrl)).toEqual([ossUrl]);
  });

  it('verifies LuminaMediaPlugin.java enforces 6s connect / 15s read timeout, concurrent speed probe, slow-node guard, redirects, >1MB and PK magic bytes', () => {
    const javaSrc = fs.readFileSync(
      path.resolve('android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java'),
      'utf8'
    );
    expect(javaSrc).toContain('openFollowedConnection(startUrl, 6000, 15000, null)');
    expect(javaSrc).toContain('rankUpdateSourcesBySpeed');
    expect(javaSrc).toContain('cancelUpdateDownload');
    expect(javaSrc).toContain('80L * 1024L');
    expect(javaSrc).toContain('expectedSize');
    expect(javaSrc).toContain('1024L * 1024L');
    expect(javaSrc).toContain('0x50');
    expect(javaSrc).toContain('0x4B');
    expect(javaSrc).toContain('0x03');
    expect(javaSrc).toContain('0x04');
    expect(javaSrc).toContain('code == 307');
    expect(javaSrc).toContain('code == 308');
  });

  it('renders AppUpdateModal with scroll lock, action callbacks, and 3-option timeout fallback UI', () => {
    const onUpdateNow = vi.fn();
    const onOpenInBrowser = vi.fn();
    const onCopyDownloadLink = vi.fn();
    const onClose = vi.fn();

    const release = {
      tagName: 'v2.0.1',
      version: '2.0.1',
      releaseNotes: '修复排序白底弹窗与多项细节',
      apkUrl: 'https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.1/app.apk',
      candidateApkUrls: [
        'https://gh-proxy.com/https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.1/app.apk',
        'https://github.com/2580369gool-svg/lumina-folio/releases/download/v2.0.1/app.apk',
      ],
      apkName: 'app.apk',
      apkSize: 28 * 1024 * 1024,
      htmlUrl: '',
    };

    const { rerender } = render(
      <AppUpdateModal
        open={true}
        currentVersion="2.0.0"
        release={release}
        downloading={false}
        downloadProgress={0}
        onUpdateNow={onUpdateNow}
        onOpenInBrowser={onOpenInBrowser}
        onCopyDownloadLink={onCopyDownloadLink}
        onClose={onClose}
      />
    );

    expect(getScrollLockCount()).toBe(1);
    expect(screen.getByText(/发现新版本 v2.0.1/)).toBeTruthy();
    expect(screen.getByText('本次更新说明')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '立即更新' }));
    expect(onUpdateNow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '稍后再说' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Timeout fallback renders clear timeout alert + 3 fallback actions
    rerender(
      <AppUpdateModal
        open={true}
        currentVersion="2.0.0"
        release={release}
        downloading={false}
        downloadProgress={0}
        downloadFailed={true}
        errorMessage="所有下载节点均超时或不可用"
        onUpdateNow={onUpdateNow}
        onOpenInBrowser={onOpenInBrowser}
        onCopyDownloadLink={onCopyDownloadLink}
        onClose={onClose}
      />
    );

    expect(screen.getByText('当前网络下载超时')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重试下载' }));
    expect(onUpdateNow).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '在浏览器中打开下载' }));
    expect(onOpenInBrowser).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '复制下载链接' }));
    expect(onCopyDownloadLink).toHaveBeenCalledTimes(1);

    // Downloading state displays live MB / speed and cancel control
    const onCancelDownload = vi.fn();
    rerender(
      <AppUpdateModal
        open={true}
        currentVersion="2.0.0"
        release={release}
        downloading={true}
        downloadProgress={28}
        downloadStage="downloading"
        downloadedBytes={8 * 1024 * 1024}
        totalBytes={28 * 1024 * 1024}
        speedBytesPerSec={1.4 * 1024 * 1024}
        onUpdateNow={onUpdateNow}
        onCancelDownload={onCancelDownload}
        onOpenInBrowser={onOpenInBrowser}
        onCopyDownloadLink={onCopyDownloadLink}
        onClose={onClose}
      />
    );
    expect(screen.getByText(/8\.0 MB \/ 28\.0 MB · 1\.4 MB\/s/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取消下载' }));
    expect(onCancelDownload).toHaveBeenCalledTimes(1);
  });

  it('parses Markdown release notes into clean headline and structured items without raw syntax', () => {
    const parsed = parseReleaseNotes(
      '### 流光影集 v2.0.2 更新说明\n- **深浅渐变**：从按键处扩散切换\n- 删除足迹地图'
    );
    expect(parsed.headline).toBe('流光影集 v2.0.2 更新说明');
    expect(parsed.items).toEqual([
      { lead: '深浅渐变', text: '从按键处扩散切换' },
      { text: '删除足迹地图' },
    ]);
  });
});

describe('DeviceAlbumPickerModal: Pagination & Large-Photo Preview', () => {
  it('opens full-screen preview on thumbnail click while checkbox toggles selection directly', async () => {
    const entries: DeviceMediaEntry[] = [
      {
        id: 'p-1',
        contentUri: 'content://media/external/images/media/1',
        displayName: 'FIRST.jpg',
        mimeType: 'image/jpeg',
        byteSize: 3 * 1024 * 1024,
        width: 4000,
        height: 3000,
        capturedAt: 1700000000000,
        bucketName: 'Camera',
        thumbnailDataUrl: 'data:image/jpeg;base64,AA==',
      },
      {
        id: 'p-2',
        contentUri: 'content://media/external/images/media/2',
        displayName: 'SECOND.jpg',
        mimeType: 'image/jpeg',
        byteSize: 4 * 1024 * 1024,
        width: 3000,
        height: 4000,
        capturedAt: 1699999999000,
        bucketName: 'Camera',
        thumbnailDataUrl: 'data:image/jpeg;base64,BB==',
      },
    ];
    const permSpy = vi.spyOn(luminaMediaBridge, 'getPermissionsStatus').mockResolvedValue({
      photos: 'all',
      mediaLocation: true,
      camera: true,
      photosPermanentlyDenied: false,
      cameraPermanentlyDenied: false,
      isNative: false,
    });
    const listSpy = vi.spyOn(luminaMediaBridge, 'listDevicePhotos').mockResolvedValue({
      items: entries,
      buckets: ['Camera'],
      totalCount: 2,
      hasMore: false,
    });

    try {
      const { container } = render(
        <DeviceAlbumPickerModal
          open={true}
          onClose={vi.fn()}
          onImportEntries={vi.fn(async () => undefined)}
          onFallbackSystemPicker={vi.fn()}
        />
      );

      await screen.findByText(/手机相册 · 共 2 张/);
      const card = container.querySelector('[data-picker-item="p-1"]') as HTMLElement;
      fireEvent.click(card);
      expect(screen.getByRole('dialog', { name: '预览相册大图' })).toBeTruthy();
      expect(screen.getByText('FIRST.jpg')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '下一张' }));
      expect(screen.getByText('SECOND.jpg')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '选择' }));
      expect(screen.getByRole('button', { name: '已选' })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /返回列表/ }));
      expect(screen.queryByRole('dialog', { name: '预览相册大图' })).toBeNull();
      expect(screen.getByRole('button', { name: /轻量入馆 \(1 张\)/ })).toBeTruthy();
    } finally {
      permSpy.mockRestore();
      listSpy.mockRestore();
    }
  });

  it('omits the Load More button, loads metadata fast (300/page, no inline base64), and seamlessly loads remaining pages on scroll', async () => {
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
    });

    const page1 = Array.from({ length: 300 }, (_, i) => makeEntry(i + 1));
    const page2 = Array.from({ length: 45 }, (_, i) => makeEntry(i + 301));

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
      .mockResolvedValueOnce({ items: page1, buckets: ['Camera'], totalCount: 345, hasMore: true })
      .mockResolvedValueOnce({ items: page2, buckets: [], totalCount: 345, hasMore: false });
    const thumbSpy = vi.spyOn(luminaMediaBridge, 'loadDeviceThumbnails').mockResolvedValue({
      'm-1': 'https://localhost/_capacitor_file_/cache/picker_thumbs/t_m-1.jpg',
    });

    try {
      const { container } = render(
        <DeviceAlbumPickerModal
          open={true}
          onClose={vi.fn()}
          onImportEntries={vi.fn(async () => undefined)}
          onFallbackSystemPicker={vi.fn()}
        />
      );

      await screen.findByText(/手机相册 · 共 345 张/);
      expect(screen.queryByRole('button', { name: /加载更多/ })).toBeNull();
      expect(listSpy).toHaveBeenNthCalledWith(1, {
        limit: 300,
        offset: 0,
        bucketName: '',
        includeThumbnails: false,
      });
      await waitFor(() => {
        expect(thumbSpy).toHaveBeenCalled();
      });

      const scrollBody = container.querySelector('.modal-scroll-body') as HTMLElement;
      fireEvent.scroll(scrollBody);

      await waitFor(() => {
        expect(listSpy).toHaveBeenNthCalledWith(2, {
          limit: 300,
          offset: 300,
          bucketName: '',
          includeThumbnails: false,
        });
      });

      const javaSrc = fs.readFileSync(
        path.resolve('android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java'),
        'utf8'
      );
      expect(javaSrc).toContain('Executors.newFixedThreadPool(4)');
      expect(javaSrc).toContain('public void loadDeviceThumbnails');
      expect(javaSrc).toContain('picker_thumbs');
    } finally {
      permSpy.mockRestore();
      listSpy.mockRestore();
      thumbSpy.mockRestore();
    }
  });
});
