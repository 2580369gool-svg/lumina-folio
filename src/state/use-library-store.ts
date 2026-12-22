import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exportLibraryZip, restoreLibraryZip, restoreLibraryZipStream } from '../media/backup-archive';
import type { buildPreviewAndPalette } from '../media/exif-palette';
import { setGlobalHapticLevel, triggerCelebrationHaptic, triggerLightHaptic } from '../media/haptics';
import { pairLivePhotoBatch } from '../media/motion-photo';
import { generateCuratedSampleArtworks } from '../media/sample-artworks';
import { luminaMediaBridge, type DeviceMediaEntry } from '../native/lumina-media';
import {
  aggregateFacets,
  createEmptyLibrarySnapshot,
  guessExtension,
  LibraryRepository,
  makePhotoId,
  queryPhotos,
} from '../storage/library-repo';
import { getDefaultFsAdapter, type FsAdapter } from '../storage/platform-fs';
import type {
  AppSettings,
  BackSideNote,
  GalleryFilter,
  GalleryViewMode,
  LibrarySnapshot,
  ManualLocation,
  PhotoItem,
  WatermarkPreset,
} from '../types/library';

export interface ImportRitualState {
  importedPhotos: PhotoItem[];
  confettiColors: string[];
  showFeelingModal: boolean;
}

export function useLibraryStore(
  fsOverride?: FsAdapter,
  previewOverride?: typeof buildPreviewAndPalette
) {
  const fs = useMemo(() => fsOverride ?? getDefaultFsAdapter(), [fsOverride]);
  const repo = useMemo(
    () => new LibraryRepository(fs, previewOverride ? { previewBuilder: previewOverride } : undefined),
    [fs, previewOverride]
  );

  const [snapshot, setSnapshot] = useState<LibrarySnapshot>(() => createEmptyLibrarySnapshot());
  const [ready, setReady] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<GalleryFilter>({});
  const [viewMode, setViewMode] = useState<GalleryViewMode>('masonry');
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [ritual, setRitual] = useState<ImportRitualState | null>(null);
  const createdBlobUrls = useRef<string[]>([]);

  useEffect(() => {
    setGlobalHapticLevel(snapshot.settings.hapticLevel ?? 'medium');
  }, [snapshot.settings.hapticLevel]);

  const hydrateThumbUrls = useCallback(
    async (photos: PhotoItem[]) => {
      const updates: Record<string, string> = {};
      for (const p of photos) {
        try {
          const url = await fs.readObjectUrl(p.thumbPath, 'image/jpeg');
          updates[p.id] = url;
          if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
        } catch {
          try {
            const url = await fs.readObjectUrl(p.originalPath, p.mimeType);
            updates[p.id] = url;
            if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
          } catch {
            updates[p.id] = '';
          }
        }
      }
      setThumbUrls((prev) => ({ ...prev, ...updates }));
    },
    [fs]
  );

  const reload = useCallback(async () => {
    const snap = await repo.loadSnapshot(true);
    setSnapshot(snap);
    setViewMode(snap.settings.defaultViewMode);
    setGlobalHapticLevel(snap.settings.hapticLevel ?? 'medium');
    await hydrateThumbUrls(snap.photos);
    setReady(true);
  }, [repo, hydrateThumbUrls]);

  useEffect(() => {
    void reload();
    return () => {
      for (const u of createdBlobUrls.current) {
        URL.revokeObjectURL(u);
      }
    };
  }, [reload]);

  const celebrateImported = useCallback(
    async (imported: PhotoItem[], nextSnap: LibrarySnapshot) => {
      if (imported.length === 0) return;
      setSnapshot(nextSnap);
      await hydrateThumbUrls(imported);
      void triggerCelebrationHaptic();
      const leadColors = imported[0]?.palette ?? ['#f59e0b', '#38bdf8', '#c084fc'];
      setRitual({
        importedPhotos: imported,
        confettiColors: ['#fde68a', '#f59e0b', ...leadColors, '#ffffff'],
        showFeelingModal: nextSnap.settings.autoPopupFeelingOnImport,
      });
    },
    [hydrateThumbUrls]
  );

  const importFiles = useCallback(
    async (files: FileList | File[], targetAlbumId?: string) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const paired = pairLivePhotoBatch(list);
      if (paired.length === 0) return;

      setBusyMessage(`正在无损归档 ${paired.length} 幅作品...`);
      try {
        const imported: PhotoItem[] = [];
        for (const entry of paired) {
          const buf = await entry.imageFile.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const liveVideoBytes = entry.videoFile
            ? new Uint8Array(await entry.videoFile.arrayBuffer())
            : undefined;

          const item = await repo.importOriginalPhoto({
            fileName: entry.imageFile.name || `RAW_${Date.now()}.jpg`,
            mimeType: entry.imageFile.type || 'image/jpeg',
            bytes,
            liveVideoBytes,
            liveMimeType: entry.videoFile?.type || undefined,
            albumIds: targetAlbumId ? [targetAlbumId] : filter.albumId ? [filter.albumId] : [],
          });
          imported.push(item);
        }

        const nextSnap = await repo.loadSnapshot(true);
        await celebrateImported(imported, nextSnap);
      } finally {
        setBusyMessage(null);
      }
    },
    [repo, filter.albumId, celebrateImported]
  );

  const importNativeEntries = useCallback(
    async (entries: DeviceMediaEntry[], targetAlbumId?: string) => {
      if (entries.length === 0) return;
      setBusyMessage(`正在从全相册无损直拷 ${entries.length} 幅原图...`);
      try {
        const imported: PhotoItem[] = [];
        for (const entry of entries) {
          const photoId = makePhotoId();
          const ext = guessExtension(entry.displayName, entry.mimeType);
          const copied = await luminaMediaBridge.copyUriToPrivateOriginal(
            entry.contentUri,
            photoId,
            ext
          );
          const item = await repo.importNativeCopiedPhoto({
            photoId,
            fileName: entry.displayName,
            mimeType: entry.mimeType,
            byteSize: copied.byteSize || entry.byteSize,
            originalPath: copied.originalPath,
            albumIds: targetAlbumId ? [targetAlbumId] : filter.albumId ? [filter.albumId] : [],
          });
          imported.push(item);
        }
        const nextSnap = await repo.loadSnapshot(true);
        await celebrateImported(imported, nextSnap);
      } finally {
        setBusyMessage(null);
      }
    },
    [repo, filter.albumId, celebrateImported]
  );

  const captureFromNativeCamera = useCallback(async (): Promise<boolean> => {
    if (!luminaMediaBridge.isNativeAvailable()) return false;
    const photoId = makePhotoId();
    const res = await luminaMediaBridge.captureWithCamera(photoId);
    if (res.cancelled || !res.originalPath) return true;

    setBusyMessage('正在将相机直拍原图无损入馆...');
    try {
      const item = await repo.importNativeCopiedPhoto({
        photoId: res.photoId || photoId,
        fileName: res.fileName || `OPPO_CAM_${Date.now()}.jpg`,
        mimeType: res.mimeType || 'image/jpeg',
        byteSize: res.byteSize || 0,
        originalPath: res.originalPath,
        albumIds: filter.albumId ? [filter.albumId] : [],
      });
      const nextSnap = await repo.loadSnapshot(true);
      await celebrateImported([item], nextSnap);
    } finally {
      setBusyMessage(null);
    }
    return true;
  }, [repo, filter.albumId, celebrateImported]);

  const loadSampleArtworks = useCallback(async () => {
    setBusyMessage('正在冲印 3 张暗房典藏样片...');
    try {
      const samples = await generateCuratedSampleArtworks();
      const imported: PhotoItem[] = [];
      for (const s of samples) {
        const item = await repo.importOriginalPhoto(s);
        imported.push(item);
      }
      const nextSnap = await repo.loadSnapshot(true);
      setSnapshot(nextSnap);
      await hydrateThumbUrls(imported);
      void triggerCelebrationHaptic();
    } finally {
      setBusyMessage(null);
    }
  }, [repo, hydrateThumbUrls]);

  const clearSamples = useCallback(async () => {
    const sampleIds = snapshot.photos.filter((p) => p.isSample).map((p) => p.id);
    await repo.clearSamplePhotos();
    const nextSnap = await repo.loadSnapshot(true);
    setSnapshot(nextSnap);
    setThumbUrls((prev) => {
      const next = { ...prev };
      for (const id of sampleIds) {
        if (next[id]?.startsWith('blob:')) URL.revokeObjectURL(next[id]);
        delete next[id];
      }
      return next;
    });
  }, [repo, snapshot.photos]);

  const updateNote = useCallback(
    async (photoId: string, patch: Partial<BackSideNote>) => {
      await repo.updatePhotoNote(photoId, patch);
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const updateMeta = useCallback(
    async (
      photoId: string,
      patch: Partial<
        Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds' | 'manualLocation'>
      >
    ) => {
      await repo.updatePhotoMeta(photoId, patch);
      void triggerLightHaptic();
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const assignManualLocation = useCallback(
    async (photoId: string, loc: ManualLocation) => {
      await repo.updatePhotoMeta(photoId, { manualLocation: loc });
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const removePhoto = useCallback(
    async (photoId: string) => {
      await repo.deletePhoto(photoId);
      setSnapshot(await repo.loadSnapshot(true));
      setThumbUrls((prev) => {
        const next = { ...prev };
        if (next[photoId]?.startsWith('blob:')) URL.revokeObjectURL(next[photoId]);
        delete next[photoId];
        return next;
      });
    },
    [repo]
  );

  const createAlbum = useCallback(
    async (name: string, description?: string) => {
      const alb = await repo.createAlbum(name, description);
      setSnapshot(await repo.loadSnapshot(true));
      return alb;
    },
    [repo]
  );

  const removeAlbum = useCallback(
    async (albumId: string) => {
      await repo.deleteAlbum(albumId);
      setFilter((prev) => (prev.albumId === albumId ? { ...prev, albumId: undefined } : prev));
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await repo.saveSettings(patch);
      if (patch.defaultViewMode) setViewMode(patch.defaultViewMode);
      if (patch.hapticLevel) setGlobalHapticLevel(patch.hapticLevel);
      setSnapshot(await repo.loadSnapshot(true));
      return updated;
    },
    [repo]
  );

  const saveWatermark = useCallback(
    async (preset: WatermarkPreset) => {
      await repo.saveWatermarkPreset(preset);
      await repo.saveSettings({ activeWatermarkPresetId: preset.id });
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const loadOriginalUrl = useCallback(
    async (photo: PhotoItem): Promise<string> => {
      return fs.readObjectUrl(photo.originalPath, photo.mimeType);
    },
    [fs]
  );

  const loadLiveVideoUrl = useCallback(
    async (photo: PhotoItem): Promise<string> => {
      if (!photo.liveVideoPath) return '';
      return fs.readObjectUrl(photo.liveVideoPath, photo.liveMimeType || 'video/mp4');
    },
    [fs]
  );

  const readOriginalBytes = useCallback(
    async (photo: PhotoItem): Promise<Uint8Array> => {
      return fs.readBinary(photo.originalPath);
    },
    [fs]
  );

  const createBackupZip = useCallback(
    async (onProgress?: (pct: number) => void): Promise<Uint8Array> => {
      const current = await repo.loadSnapshot(true);
      return exportLibraryZip(fs, current, onProgress);
    },
    [fs, repo]
  );

  const restoreFromBackupZip = useCallback(
    async (zipBytes: Uint8Array, mode: 'replace' | 'merge', onProgress?: (pct: number) => void) => {
      const restored = await restoreLibraryZip(fs, zipBytes, mode, onProgress);
      const reloaded = await repo.loadSnapshot(true);
      setSnapshot(reloaded);
      await hydrateThumbUrls(restored.photos);
    },
    [fs, repo, hydrateThumbUrls]
  );

  const restoreFromBackupFile = useCallback(
    async (file: File, mode: 'replace' | 'merge', onProgress?: (pct: number) => void) => {
      const SLICE = 2 * 1024 * 1024;
      async function* fileChunks() {
        if (file.size < 4) throw new Error('Invalid backup archive: empty file');
        const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        if (magic[0] !== 0x50 || magic[1] !== 0x4b) {
          throw new Error('Invalid backup archive: not a valid ZIP file');
        }
        for (let offset = 0; offset < file.size; offset += SLICE) {
          const buf = await file.slice(offset, Math.min(file.size, offset + SLICE)).arrayBuffer();
          yield new Uint8Array(buf);
        }
      }
      const restored = await restoreLibraryZipStream(fs, fileChunks(), file.size, mode, onProgress);
      const reloaded = await repo.loadSnapshot(true);
      setSnapshot(reloaded);
      await hydrateThumbUrls(restored.photos);
    },
    [fs, repo, hydrateThumbUrls]
  );

  const visiblePhotos = useMemo(
    () => queryPhotos(snapshot.photos, filter, snapshot.settings.defaultSortBy),
    [snapshot.photos, filter, snapshot.settings.defaultSortBy]
  );
  const facets = useMemo(() => aggregateFacets(snapshot.photos), [snapshot.photos]);
  const activeWatermark = useMemo(
    () =>
      snapshot.watermarkPresets.find((w) => w.id === snapshot.settings.activeWatermarkPresetId) ??
      snapshot.watermarkPresets[0],
    [snapshot.watermarkPresets, snapshot.settings.activeWatermarkPresetId]
  );

  const totalRawBytes = useMemo(
    () => snapshot.photos.reduce((sum, p) => sum + (p.byteSize || 0), 0),
    [snapshot.photos]
  );

  return {
    fs,
    ready,
    busyMessage,
    snapshot,
    visiblePhotos,
    facets,
    filter,
    setFilter,
    viewMode,
    setViewMode,
    thumbUrls,
    ritual,
    setRitual,
    activeWatermark,
    totalRawBytes,
    importFiles,
    importNativeEntries,
    captureFromNativeCamera,
    loadSampleArtworks,
    clearSamples,
    updateNote,
    updateMeta,
    assignManualLocation,
    removePhoto,
    createAlbum,
    removeAlbum,
    updateSettings,
    saveWatermark,
    loadOriginalUrl,
    loadLiveVideoUrl,
    readOriginalBytes,
    createBackupZip,
    restoreFromBackupZip,
    restoreFromBackupFile,
  };
}
