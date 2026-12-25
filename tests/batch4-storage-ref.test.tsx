import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import { PhotoExifDetailSheet } from '../src/components/PhotoExifDetailSheet';
import { SettingsBackupModal } from '../src/components/SettingsBackupModal';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import {
  computeLibraryStorageStats,
  createEmptyLibrarySnapshot,
  getPhotoStorageMode,
  LibraryRepository,
} from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

const makeLegacyLocalPhoto = (id: string, byteSize = 6 * 1024 * 1024): PhotoItem =>
  ({
    id,
    collectionNumber: `NO.${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize,
    width: 4096,
    height: 3072,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1000,
    exif: { model: 'OPPO Find X9 Pro' },
    palette: ['#d97706', '#0369a1', '#312e81'],
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: '老馆藏',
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
  }) as PhotoItem;

describe('Batch 4: Dual Storage Mode (Legacy Local Copy + Lightweight URI Ref)', () => {
  it('treats legacy records without storageMode as local_copy and imports uri_ref without writing originals/', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs);

    const legacy = makeLegacyLocalPhoto('001', 8 * 1024 * 1024);
    expect(getPhotoStorageMode(legacy)).toBe('local_copy');

    await fs.writeBinary('thumbs/photo_ref_1.jpg', new Uint8Array(60 * 1024));
    const refPhoto = await repo.importUriRefPhoto({
      photoId: 'photo_ref_1',
      sourceUri: 'content://media/external/images/media/9988',
      fileName: 'FIND_X9_50MP.jpg',
      mimeType: 'image/jpeg',
      byteSize: 12 * 1024 * 1024,
      width: 8192,
      height: 6144,
      thumbPath: 'thumbs/photo_ref_1.jpg',
      thumbByteSize: 60 * 1024,
      exif: { model: 'OPPO Find X9 Pro', latitude: 30.6586, longitude: 104.0648 },
      palette: ['#f59e0b', '#38bdf8', '#1e293b'],
      isLivePhoto: true,
    });

    expect(getPhotoStorageMode(refPhoto)).toBe('uri_ref');
    expect(refPhoto.originalPath).toBe('');
    expect(refPhoto.sourceUri).toBe('content://media/external/images/media/9988');
    expect(refPhoto.liveSourceUri).toBe('content://media/external/images/media/9988');

    // Compute storage stats across mixed legacy + uri_ref library
    const stats = computeLibraryStorageStats([legacy, refPhoto]);
    expect(stats.totalCount).toBe(2);
    expect(stats.localCopyCount).toBe(1);
    expect(stats.uriRefCount).toBe(1);
    expect(stats.savedBytes).toBe(12 * 1024 * 1024 - 60 * 1024);
    expect(stats.appOccupiedBytes).toBeLessThan(9 * 1024 * 1024);

    // Missing -> Relink -> Lock as local_copy lifecycle
    const marked = await repo.markOriginalMissing(refPhoto.id, true);
    expect(marked?.originalMissing).toBe(true);

    const relinked = await repo.relinkPhotoSourceUri(refPhoto.id, {
      sourceUri: 'content://media/external/images/media/9999',
    });
    expect(relinked.originalMissing).toBe(false);
    expect(relinked.sourceUri).toBe('content://media/external/images/media/9999');

    const locked = await repo.convertUriRefToLocalCopy(refPhoto.id, {
      originalPath: 'originals/photo_ref_1.jpg',
      byteSize: 12 * 1024 * 1024,
    });
    expect(getPhotoStorageMode(locked)).toBe('local_copy');
    expect(locked.originalPath).toBe('originals/photo_ref_1.jpg');
  });

  it('shows graceful missing-original banner in ImmersiveViewer with relink and remove actions', () => {
    const onRelink = vi.fn();
    const missingRefPhoto: PhotoItem = {
      ...makeLegacyLocalPhoto('002'),
      storageMode: 'uri_ref',
      originalPath: '',
      sourceUri: 'content://media/external/images/media/404',
      originalMissing: true,
    };

    render(
      <ImmersiveViewer
        photos={[missingRefPhoto]}
        currentIndex={0}
        thumbUrls={{ '002': 'blob:thumb' }}
        albums={[]}
        onChangeIndex={vi.fn()}
        onClose={vi.fn()}
        onLoadOriginalUrl={vi.fn(async () => '')}
        onUpdateMeta={vi.fn(async () => undefined)}
        onUpdateNote={vi.fn(async () => undefined)}
        onDeletePhoto={vi.fn(async () => undefined)}
        onRelinkOriginal={onRelink}
      />
    );

    expect(screen.getByText(/系统原图已移动或删除（当前为馆藏缩略图）/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /重新关联原图/ }));
    expect(onRelink).toHaveBeenCalledWith(missingRefPhoto);

    // Dismissing keeps viewing thumbnail cleanly
    fireEvent.click(screen.getByLabelText('仅保留缩略图'));
    expect(screen.queryByText(/系统原图已移动或删除/)).toBeNull();
  });

  it('offers single-photo private lock in PhotoExifDetailSheet for uri_ref photos', () => {
    const onLock = vi.fn(async () => true);
    const refPhoto: PhotoItem = {
      ...makeLegacyLocalPhoto('003'),
      storageMode: 'uri_ref',
      originalPath: '',
      sourceUri: 'content://media/external/images/media/777',
      originalMissing: false,
    };

    render(
      <PhotoExifDetailSheet
        open={true}
        photo={refPhoto}
        onClose={vi.fn()}
        onLockAsLocalCopy={onLock}
      />
    );

    expect(screen.getByText('相册引用（仅本地缩略图）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /私密锁存/ }));
    expect(onLock).toHaveBeenCalledWith(refPhoto);
  });

  it('removes ZIP backup/restore UI from SettingsBackupModal and displays local vs saved storage stats', () => {
    const snap = createEmptyLibrarySnapshot();
    render(
      <SettingsBackupModal
        open={true}
        snapshot={snap}
        storageStats={{
          totalCount: 126,
          localCopyCount: 116,
          uriRefCount: 10,
          appOccupiedBytes: 755 * 1024 * 1024,
          savedBytes: 98 * 1024 * 1024,
        }}
        currentVersion="2.0.0"
        onCheckUpdate={vi.fn()}
        onClose={vi.fn()}
        onUpdateSettings={vi.fn(async () => snap.settings)}
        onNotify={vi.fn()}
      />
    );

    expect(screen.getByText('暗房设置 · 权限与存储')).toBeTruthy();
    expect(screen.getByText(/已为手机节省约 98\.00 MB/)).toBeTruthy();
    expect(screen.queryByText(/一键本地无损备份包/)).toBeNull();
    expect(screen.queryByText(/导出无损备份包/)).toBeNull();
    expect(screen.queryByText(/选择备份包恢复/)).toBeNull();
  });
});
