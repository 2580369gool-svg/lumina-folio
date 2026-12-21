import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exportLibraryZip, restoreLibraryZip, restoreLibraryZipStream } from '../media/backup-archive';
import type { buildPreviewAndPalette } from '../media/exif-palette';
import { triggerCelebrationHaptic, triggerLightHaptic } from '../media/haptics';
import { generateCuratedSampleArtworks } from '../media/sample-artworks';
import {
  aggregateFacets,
  createEmptyLibrarySnapshot,
  LibraryRepository,
  queryPhotos,
} from '../storage/library-repo';
import { getDefaultFsAdapter, type FsAdapter } from '../storage/platform-fs';
import type {
  AppSettings,
  BackSideNote,
  GalleryFilter,
  GalleryViewMode,
  LibrarySnapshot,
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

  const hydrateThumbUrls = useCallback(
    async (photos: PhotoItem[]) => {
      const updates: Record<string, string> = {};
      for (const p of photos) {
        try {
          const url = await fs.readObjectUrl(p.thumbPath, 'image/jpeg');
          updates[p.id] = url;
          if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
        } catch {
          // Fallback to original path if thumb missing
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

  const importFiles = useCallback(
    async (files: FileList | File[], targetAlbumId?: string) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setBusyMessage(`正在无损归档 ${list.length} 张原图...`);
      try {
        const imported: PhotoItem[] = [];
        for (const file of list) {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const item = await repo.importOriginalPhoto({
            fileName: file.name || `RAW_${Date.now()}.jpg`,
            mimeType: file.type || 'image/jpeg',
            bytes,
            albumIds: targetAlbumId ? [targetAlbumId] : filter.albumId ? [filter.albumId] : [],
          });
          imported.push(item);
        }

        const nextSnap = await repo.loadSnapshot(true);
        setSnapshot(nextSnap);
        await hydrateThumbUrls(imported);

        void triggerCelebrationHaptic();
        const leadColors = imported[0]?.palette ?? ['#f59e0b', '#38bdf8', '#c084fc'];
        setRitual({
          importedPhotos: imported,
          confettiColors: ['#fde68a', '#f59e0b', ...leadColors, '#ffffff'],
          showFeelingModal: nextSnap.settings.autoPopupFeelingOnImport,
        });
      } finally {
        setBusyMessage(null);
      }
    },
    [repo, filter.albumId, hydrateThumbUrls]
  );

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
    await repo.clearSamplePhotos();
    const nextSnap = await repo.loadSnapshot(true);
    setSnapshot(nextSnap);
  }, [repo]);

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
      patch: Partial<Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds'>>
    ) => {
      await repo.updatePhotoMeta(photoId, patch);
      void triggerLightHaptic();
      setSnapshot(await repo.loadSnapshot(true));
    },
    [repo]
  );

  const removePhoto = useCallback(
    async (photoId: string) => {
      await repo.deletePhoto(photoId);
      setSnapshot(await repo.loadSnapshot(true));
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
      const url = await fs.readObjectUrl(photo.originalPath, photo.mimeType);
      if (url.startsWith('blob:')) createdBlobUrls.current.push(url);
      return url;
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

  const visiblePhotos = useMemo(() => queryPhotos(snapshot.photos, filter), [snapshot.photos, filter]);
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
    loadSampleArtworks,
    clearSamples,
    updateNote,
    updateMeta,
    removePhoto,
    createAlbum,
    removeAlbum,
    updateSettings,
    saveWatermark,
    loadOriginalUrl,
    readOriginalBytes,
    createBackupZip,
    restoreFromBackupZip,
    restoreFromBackupFile,
  };
}
