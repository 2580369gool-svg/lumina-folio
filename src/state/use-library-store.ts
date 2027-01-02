import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { buildPreviewAndPalette } from '../media/exif-palette';
import { setGlobalHapticLevel, triggerCelebrationHaptic, triggerLightHaptic } from '../media/haptics';
import { pairLivePhotoBatch } from '../media/motion-photo';
import { generateCuratedSampleArtworks } from '../media/sample-artworks';
import { luminaMediaBridge, type DeviceMediaEntry } from '../native/lumina-media';
import {
  aggregateFacets,
  computeLibraryStorageStats,
  createEmptyLibrarySnapshot,
  getPhotoStorageMode,
  guessExtension,
  LibraryRepository,
  makePhotoId,
  queryPhotos,
} from '../storage/library-repo';
import { getDefaultFsAdapter, type FsAdapter } from '../storage/platform-fs';
import type {
  Album,
  AppSettings,
  BackSideNote,
  GalleryFilter,
  GalleryViewMode,
  LibrarySnapshot,
  ManualLocation,
  PhotoItem,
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
      if (photos.length === 0) return;

      const loadSingle = async (p: PhotoItem): Promise<[string, string]> => {
        try {
          const url = await fs.readObjectUrl(p.thumbPath, 'image/jpeg');
          if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
          return [p.id, url];
        } catch {
          try {
            const url = await fs.readObjectUrl(p.originalPath, p.mimeType);
            if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
            return [p.id, url];
          } catch {
            return [p.id, ''];
          }
        }
      };

      // Prioritize first-screen photos concurrently, then stream remaining batches of 8
      const FIRST_BATCH = 12;
      const BATCH_SIZE = 8;
      let cursor = 0;
      while (cursor < photos.length) {
        const size = cursor === 0 ? FIRST_BATCH : BATCH_SIZE;
        const slice = photos.slice(cursor, cursor + size);
        cursor += size;
        const entries = await Promise.all(slice.map(loadSingle));
        const updates: Record<string, string> = {};
        for (const [id, url] of entries) {
          updates[id] = url;
        }
        setThumbUrls((prev) => ({ ...prev, ...updates }));
      }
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
    async (
      files: FileList | File[],
      targetAlbumId?: string
    ): Promise<{ importedCount: number; skippedVideosOnly: boolean }> => {
      const list = Array.from(files);
      if (list.length === 0) return { importedCount: 0, skippedVideosOnly: false };
      const paired = pairLivePhotoBatch(list);
      if (paired.length === 0) {
        const hasVideo = list.some(
          (f) => f.type.startsWith('video/') || /\.(mp4|mov)$/i.test(f.name || '')
        );
        return { importedCount: 0, skippedVideosOnly: hasVideo };
      }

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
        return { importedCount: imported.length, skippedVideosOnly: false };
      } finally {
        setBusyMessage(null);
      }
    },
    [repo, filter.albumId, celebrateImported]
  );

  const importNativeEntries = useCallback(
    async (entries: DeviceMediaEntry[], targetAlbumId?: string) => {
      if (entries.length === 0) return;
      const existingSnap = await repo.loadSnapshot();
      const existingUris = new Set(
        existingSnap.photos.map((p) => p.sourceUri).filter((u): u is string => Boolean(u))
      );
      const uniqueEntries = entries.filter((e) => !existingUris.has(e.contentUri));
      if (uniqueEntries.length === 0) return;

      setBusyMessage(`正在以相册引用模式轻量化入馆 ${uniqueEntries.length} 幅作品...`);
      try {
        const imported: PhotoItem[] = [];
        for (const entry of uniqueEntries) {
          try {
            const photoId = makePhotoId();
            const inspected = await luminaMediaBridge.inspectUriForReference(
              entry.contentUri,
              photoId
            );
            const item = await repo.importUriRefPhoto({
              photoId,
              sourceUri: entry.contentUri,
              fileName: entry.displayName,
              mimeType: entry.mimeType || 'image/jpeg',
              byteSize: inspected.byteSize || entry.byteSize,
              width: inspected.width || entry.width || 1200,
              height: inspected.height || entry.height || 900,
              thumbPath: inspected.thumbPath,
              thumbByteSize: inspected.thumbByteSize,
              exif: inspected.exif ?? {},
              palette: inspected.palette ?? ['#d97706', '#0369a1', '#312e81'],
              capturedAt: inspected.capturedAt ?? entry.capturedAt,
              isLivePhoto: inspected.isLivePhoto,
              liveSourceUri: inspected.isLivePhoto ? entry.contentUri : undefined,
              albumIds: targetAlbumId ? [targetAlbumId] : filter.albumId ? [filter.albumId] : [],
            });
            imported.push(item);
          } catch {
            // Isolate per-item import errors so remaining selected photos still succeed
          }
        }
        if (imported.length > 0) {
          const nextSnap = await repo.loadSnapshot(true);
          await celebrateImported(imported, nextSnap);
        }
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
    if (res.cancelled) return true;

    setBusyMessage('正在将相机直拍作品入馆...');
    try {
      let item: PhotoItem;
      if (res.storageMode === 'uri_ref' && res.sourceUri) {
        const finalId = res.photoId || photoId;
        const inspected = await luminaMediaBridge.inspectUriForReference(res.sourceUri, finalId);
        item = await repo.importUriRefPhoto({
          photoId: finalId,
          sourceUri: res.sourceUri,
          fileName: res.fileName || `Lumina_${Date.now()}.jpg`,
          mimeType: res.mimeType || 'image/jpeg',
          byteSize: inspected.byteSize || res.byteSize || 0,
          width: inspected.width || 1200,
          height: inspected.height || 900,
          thumbPath: inspected.thumbPath,
          thumbByteSize: inspected.thumbByteSize,
          exif: inspected.exif ?? {},
          palette: inspected.palette ?? ['#d97706', '#0369a1', '#312e81'],
          capturedAt: inspected.capturedAt,
          isLivePhoto: inspected.isLivePhoto,
          liveSourceUri: inspected.isLivePhoto ? res.sourceUri : undefined,
          albumIds: filter.albumId ? [filter.albumId] : [],
        });
      } else if (res.originalPath) {
        item = await repo.importNativeCopiedPhoto({
          photoId: res.photoId || photoId,
          fileName: res.fileName || `Lumina_CAM_${Date.now()}.jpg`,
          mimeType: res.mimeType || 'image/jpeg',
          byteSize: res.byteSize || 0,
          originalPath: res.originalPath,
          albumIds: filter.albumId ? [filter.albumId] : [],
        });
      } else {
        return true;
      }
      const nextSnap = await repo.loadSnapshot(true);
      await celebrateImported([item], nextSnap);
    } finally {
      setBusyMessage(null);
    }
    return true;
  }, [repo, filter.albumId, celebrateImported]);

  const loadSampleArtworks = useCallback(async () => {
    setBusyMessage('正在冲印 5 张暗房典藏样片...');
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

  const reorderAlbums = useCallback(
    async (orderedAlbumIds: string[]) => {
      setSnapshot((prev) => {
        const map = new Map(prev.albums.map((a) => [a.id, a]));
        const nextAlbums = orderedAlbumIds
          .map((id) => map.get(id))
          .filter((a): a is Album => Boolean(a));
        for (const alb of prev.albums) {
          if (!orderedAlbumIds.includes(alb.id)) nextAlbums.push(alb);
        }
        return {
          ...prev,
          albums: nextAlbums.map((a, idx) => ({ ...a, order: idx })),
        };
      });
      await repo.reorderAlbums(orderedAlbumIds);
    },
    [repo]
  );

  const reorderAlbumPhotos = useCallback(
    async (albumId: string, orderedPhotoIds: string[]) => {
      setSnapshot((prev) => ({
        ...prev,
        albums: prev.albums.map((a) =>
          a.id === albumId ? { ...a, photoOrder: [...orderedPhotoIds] } : a
        ),
      }));
      // Reset explicit sortBy so the user's curated album order takes effect immediately
      setFilter((prev) => (prev.albumId === albumId && prev.sortBy ? { ...prev, sortBy: undefined } : prev));
      await repo.reorderAlbumPhotos(albumId, orderedPhotoIds);
    },
    [repo]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const updated = await repo.saveSettings(patch);
      if (patch.defaultViewMode) setViewMode(patch.defaultViewMode);
      if (patch.hapticLevel) setGlobalHapticLevel(patch.hapticLevel);
      setSnapshot((prev) => ({
        ...prev,
        settings: updated,
      }));
      return updated;
    },
    [repo]
  );

  const loadOriginalUrl = useCallback(
    async (photo: PhotoItem): Promise<string> => {
      if (getPhotoStorageMode(photo) === 'uri_ref') {
        if (!photo.sourceUri) {
          await repo.markOriginalMissing(photo.id, true);
          setSnapshot(await repo.loadSnapshot(true));
          return '';
        }
        const ext = guessExtension(photo.fileName, photo.mimeType);
        const resolved = await luminaMediaBridge.resolveUriForViewer(photo.sourceUri, photo.id, ext);
        if (resolved.missing || !resolved.url) {
          await repo.markOriginalMissing(photo.id, true);
          setSnapshot(await repo.loadSnapshot(true));
          return '';
        }
        if (photo.originalMissing) {
          await repo.markOriginalMissing(photo.id, false);
          setSnapshot(await repo.loadSnapshot(true));
        }
        return resolved.url;
      }
      return fs.readObjectUrl(photo.originalPath, photo.mimeType);
    },
    [fs, repo]
  );

  const loadLiveVideoUrl = useCallback(
    async (photo: PhotoItem): Promise<string> => {
      if (photo.liveVideoPath) {
        return fs.readObjectUrl(photo.liveVideoPath, photo.liveMimeType || 'video/mp4');
      }
      const source = photo.liveSourceUri || photo.sourceUri;
      if (getPhotoStorageMode(photo) === 'uri_ref' && source) {
        const res = await luminaMediaBridge.extractLiveVideoToTempCache(source, photo.id);
        if (res.found && res.url) {
          return res.url;
        }
      }
      return '';
    },
    [fs]
  );

  const relinkPhotoFromNativeEntry = useCallback(
    async (photoId: string, entry: DeviceMediaEntry) => {
      setBusyMessage('正在重新关联系统相册原图...');
      try {
        const inspected = await luminaMediaBridge.inspectUriForReference(entry.contentUri, photoId);
        const updated = await repo.relinkPhotoSourceUri(photoId, {
          sourceUri: entry.contentUri,
          fileName: entry.displayName,
          mimeType: entry.mimeType || 'image/jpeg',
          byteSize: inspected.byteSize || entry.byteSize,
          width: inspected.width || entry.width,
          height: inspected.height || entry.height,
          thumbPath: inspected.thumbPath,
          thumbByteSize: inspected.thumbByteSize,
          exif: inspected.exif,
          palette: inspected.palette,
          isLivePhoto: inspected.isLivePhoto,
        });
        const nextSnap = await repo.loadSnapshot(true);
        setSnapshot(nextSnap);
        await hydrateThumbUrls([updated]);
      } finally {
        setBusyMessage(null);
      }
    },
    [repo, hydrateThumbUrls]
  );

  const lockPhotoAsLocalCopy = useCallback(
    async (photo: PhotoItem): Promise<boolean> => {
      if (getPhotoStorageMode(photo) === 'local_copy') return true;
      if (!photo.sourceUri || !luminaMediaBridge.isNativeAvailable()) return false;

      setBusyMessage('正在将原图私密锁存至本机馆藏...');
      try {
        const ext = guessExtension(photo.fileName, photo.mimeType);
        const copied = await luminaMediaBridge.copyUriToPrivateOriginal(
          photo.sourceUri,
          photo.id,
          ext
        );
        await repo.convertUriRefToLocalCopy(photo.id, {
          originalPath: copied.originalPath,
          byteSize: copied.byteSize || photo.byteSize,
        });
        setSnapshot(await repo.loadSnapshot(true));
        void triggerLightHaptic();
        return true;
      } finally {
        setBusyMessage(null);
      }
    },
    [repo]
  );

  const visiblePhotos = useMemo(
    () => queryPhotos(snapshot.photos, filter, snapshot.settings.defaultSortBy, snapshot.albums),
    [snapshot.photos, filter, snapshot.settings.defaultSortBy, snapshot.albums]
  );
  const facets = useMemo(() => aggregateFacets(snapshot.photos), [snapshot.photos]);

  const storageStats = useMemo(
    () => computeLibraryStorageStats(snapshot.photos),
    [snapshot.photos]
  );

  return {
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
    storageStats,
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
    reorderAlbums,
    reorderAlbumPhotos,
    updateSettings,
    loadOriginalUrl,
    loadLiveVideoUrl,
    relinkPhotoFromNativeEntry,
    lockPhotoAsLocalCopy,
  };
}
