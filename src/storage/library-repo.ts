import {
  buildPlaceholderPreview,
  buildPreviewAndPalette,
  formatFocalLengthLabel,
  parseExifFromBytes,
} from '../media/exif-palette';
import { extractMotionPhotoVideo } from '../media/motion-photo';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_BACK_SIDE_NOTE,
  DEFAULT_WATERMARK_PRESETS,
  type Album,
  type AppSettings,
  type BackSideNote,
  type GalleryFilter,
  type LibrarySnapshot,
  type NativeCopiedPhotoInput,
  type PhotoItem,
  type PhotoSortBy,
  type PhotoStorageMode,
  type RawPhotoInput,
  type UriRefPhotoInput,
  type WatermarkPreset,
} from '../types/library';
import type { FsAdapter } from './platform-fs';

export const LIBRARY_METADATA_PATH = 'metadata/library.json';

/**
 * Strips meaningless Android MediaStore row IDs ("19366", "1000026586.jpg", "msf:19367"),
 * generic camera/screenshot/download filenames ("Screenshot_2026-..._com.xxx", "IMG_...",
 * "mmexport...", "QQ图片...", UUIDs/hashes), and auto-populated raw fileNames so photos
 * without a handwritten title stay clean in the gallery.
 */
export function stripFileExtension(rawName?: string): string {
  if (!rawName) return '';
  const decoded = (() => {
    try {
      return decodeURIComponent(rawName.trim());
    } catch {
      return rawName.trim();
    }
  })();
  return decoded
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .trim();
}

export function sanitizeImportedTitle(rawNameOrTitle?: string, sourceFileName?: string): string {
  if (!rawNameOrTitle) return '';
  const base = stripFileExtension(rawNameOrTitle);
  if (!base) return '';
  if (sourceFileName) {
    const fileBase = stripFileExtension(sourceFileName);
    if (fileBase && base.toLowerCase() === fileBase.toLowerCase()) {
      return '';
    }
  }
  if (/^\d[\d_-]*$/.test(base)) return '';
  if (/^(msf|image|document|media|raw)[:_-]?\d+$/i.test(base)) return '';
  if (
    /^(IMG|DSC|PXL|MVIMG|VID|Screenshot|ScreenShot|Record|mmexport|wx_camera|MicroMsg|WeiXin|QQ图片|Photo|Burst|LuminaCam|Lumina|OPPO_CAM|SAVE|Saved|Download|download|Pic|Picture|Camera|Image|PhotoPicker|edit|temp)[_-]?[\d\w.-]*$/i.test(
      base
    ) &&
    (/\d{4,}/.test(base) || /[_-]\d/.test(base) || /^Screenshot/i.test(base) || /^mmexport/i.test(base) || /^wx_camera/i.test(base))
  ) {
    return '';
  }
  // Long hex/UUID or package-suffixed auto-generated names (e.g. a1b2c3d4e5f6..., com.tencent.mm)
  if (/^[0-9a-f]{16,}$/i.test(base.replace(/[-_]/g, ''))) return '';
  if (/\bcom\.[a-z0-9_]+(\.[a-z0-9_]+)+/i.test(base)) return '';
  return base;
}

export interface LibraryRepoOptions {
  previewBuilder?: typeof buildPreviewAndPalette;
  exifParser?: typeof parseExifFromBytes;
}

export function makePhotoId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `photo_${Date.now().toString(36)}_${rand}`;
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function guessExtension(fileName: string, mimeType: string): string {
  const match = /\.([a-zA-Z0-9]{2,5})$/.exec(fileName.trim());
  if (match) return match[1].toLowerCase();
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('heic')) return 'heic';
  if (mimeType.includes('heif')) return 'heif';
  return 'jpg';
}

export function createEmptyLibrarySnapshot(): LibrarySnapshot {
  return {
    version: 2,
    nextCollectionSeq: 1,
    photos: [],
    albums: [],
    watermarkPresets: DEFAULT_WATERMARK_PRESETS.map((p) => ({ ...p })),
    settings: { ...DEFAULT_APP_SETTINGS },
  };
}

export class LibraryRepository {
  private readonly fs: FsAdapter;
  private readonly previewBuilder: typeof buildPreviewAndPalette;
  private readonly exifParser: typeof parseExifFromBytes;
  private cache: LibrarySnapshot | null = null;

  constructor(fs: FsAdapter, options?: LibraryRepoOptions) {
    this.fs = fs;
    this.previewBuilder = options?.previewBuilder ?? buildPreviewAndPalette;
    this.exifParser = options?.exifParser ?? parseExifFromBytes;
  }

  async loadSnapshot(forceReload = false): Promise<LibrarySnapshot> {
    if (this.cache && !forceReload) {
      return structuredClone(this.cache);
    }
    const stored = await this.fs.readJson<LibrarySnapshot>(LIBRARY_METADATA_PATH);
    if (!stored || typeof stored !== 'object' || !Array.isArray(stored.photos)) {
      const fresh = createEmptyLibrarySnapshot();
      this.cache = fresh;
      return structuredClone(fresh);
    }
    const cleanedPhotos = stored.photos.map((p) => {
      if (p?.backNote && typeof p.backNote.title === 'string' && p.backNote.title.trim()) {
        const cleaned = sanitizeImportedTitle(p.backNote.title, p.fileName);
        if (cleaned !== p.backNote.title) {
          return {
            ...p,
            backNote: {
              ...p.backNote,
              title: cleaned,
            },
          };
        }
      }
      return p;
    });
    const hydrated: LibrarySnapshot = {
      version: Math.max(2, stored.version ?? 1),
      nextCollectionSeq: stored.nextCollectionSeq ?? cleanedPhotos.length + 1,
      photos: cleanedPhotos,
      albums: Array.isArray(stored.albums) ? stored.albums : [],
      watermarkPresets:
        Array.isArray(stored.watermarkPresets) && stored.watermarkPresets.length > 0
          ? stored.watermarkPresets
          : DEFAULT_WATERMARK_PRESETS.map((p) => ({ ...p })),
      settings: { ...DEFAULT_APP_SETTINGS, ...(stored.settings ?? {}) },
    };
    this.cache = hydrated;
    return structuredClone(hydrated);
  }

  private async persist(snapshot: LibrarySnapshot): Promise<void> {
    this.cache = structuredClone(snapshot);
    await this.fs.writeJson(LIBRARY_METADATA_PATH, snapshot);
  }

  async importOriginalPhoto(input: RawPhotoInput): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const id = makePhotoId();
    const ext = guessExtension(input.fileName, input.mimeType);
    const originalPath = `originals/${id}.${ext}`;
    const thumbPath = `thumbs/${id}.jpg`;

    // 1. Write 100% untouched raw bytes first
    await this.fs.writeBinary(originalPath, input.bytes);

    // 2. Detect embedded OPPO / Android Motion Photo video stream or save paired live video
    let liveVideoPath: string | undefined;
    let liveMimeType: string | undefined;
    if (input.liveVideoBytes && input.liveVideoBytes.byteLength > 0) {
      const liveExt = input.liveMimeType?.includes('quicktime') ? 'mov' : 'mp4';
      liveVideoPath = `live/${id}.${liveExt}`;
      liveMimeType = input.liveMimeType || 'video/mp4';
      await this.fs.writeBinary(liveVideoPath, input.liveVideoBytes);
    } else {
      const embedded = extractMotionPhotoVideo(input.bytes);
      if (embedded) {
        liveVideoPath = `live/${id}.mp4`;
        liveMimeType = embedded.mimeType;
        await this.fs.writeBinary(liveVideoPath, embedded.videoBytes);
      }
    }

    // 3. Parse EXIF & build lightweight preview + ambient 3-color palette
    const parsedExif = await this.exifParser(input.bytes);
    const exif = { ...parsedExif, ...(input.exifOverride ?? {}) };
    let preview: Awaited<ReturnType<typeof buildPreviewAndPalette>>;
    try {
      preview = await this.previewBuilder(input.bytes, input.mimeType, exif.orientation);
    } catch {
      preview = await buildPlaceholderPreview(input.fileName);
    }
    await this.fs.writeBinary(thumbPath, preview.thumbBytes);

    const seq = snap.nextCollectionSeq;
    const collectionNumber = `NO.${String(seq).padStart(3, '0')}`;
    const now = Date.now();

    const backNote: BackSideNote = {
      ...DEFAULT_BACK_SIDE_NOTE,
      title: input.initialNote?.title !== undefined ? input.initialNote.title : '',
      ...input.initialNote,
    };

    const item: PhotoItem = {
      id,
      collectionNumber,
      fileName: input.fileName,
      mimeType: input.mimeType || 'image/jpeg',
      byteSize: input.bytes.byteLength,
      width: preview.width,
      height: preview.height,
      originalPath,
      thumbPath,
      importedAt: now,
      capturedAt: exif.capturedAt ?? now,
      exif,
      palette: preview.palette,
      albumIds: input.albumIds ? [...input.albumIds] : [],
      rating: 5,
      isMasterpiece: false,
      framingMode: snap.settings.defaultFramingMode,
      backNote,
      isLivePhoto: Boolean(liveVideoPath),
      liveVideoPath,
      liveMimeType,
      isSample: input.isSample,
      storageMode: 'local_copy',
      thumbByteSize: preview.thumbBytes.byteLength,
    };

    snap.nextCollectionSeq = seq + 1;
    snap.photos.unshift(item);

    if (item.albumIds.length > 0) {
      for (const alb of snap.albums) {
        if (item.albumIds.includes(alb.id) && !alb.coverPhotoId) {
          alb.coverPhotoId = item.id;
        }
      }
    }

    await this.persist(snap);
    return structuredClone(item);
  }

  /**
   * Registers an original photo whose raw bytes were already streamed straight to `originals/<id>.<ext>`
   * on the native Java background thread (e.g. via `MediaStore.setRequireOriginal` or system camera).
   */
  async importNativeCopiedPhoto(input: NativeCopiedPhotoInput): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const id = input.photoId;
    const thumbPath = `thumbs/${id}.jpg`;

    // Stream directly via WebView C++ _capacitor_file_ URL when available to avoid Base64 3x RAM expansion
    let rawBytes: Uint8Array;
    try {
      const fileUrl = await this.fs.readObjectUrl(input.originalPath, input.mimeType);
      if (fileUrl.startsWith('http://') || fileUrl.startsWith('https://')) {
        const resp = await fetch(fileUrl);
        rawBytes = new Uint8Array(await resp.arrayBuffer());
      } else {
        if (fileUrl.startsWith('blob:')) URL.revokeObjectURL(fileUrl);
        rawBytes = await this.fs.readBinary(input.originalPath);
      }
    } catch {
      rawBytes = await this.fs.readBinary(input.originalPath);
    }

    let liveVideoPath = input.liveVideoPath;
    let liveMimeType = input.liveMimeType;
    if (!liveVideoPath) {
      const embedded = extractMotionPhotoVideo(rawBytes);
      if (embedded) {
        liveVideoPath = `live/${id}.mp4`;
        liveMimeType = embedded.mimeType;
        await this.fs.writeBinary(liveVideoPath, embedded.videoBytes);
      }
    }

    const exif = await this.exifParser(rawBytes);
    let preview: Awaited<ReturnType<typeof buildPreviewAndPalette>>;
    try {
      preview = await this.previewBuilder(rawBytes, input.mimeType, exif.orientation);
    } catch {
      preview = await buildPlaceholderPreview(input.fileName);
    }
    await this.fs.writeBinary(thumbPath, preview.thumbBytes);

    const seq = snap.nextCollectionSeq;
    const collectionNumber = `NO.${String(seq).padStart(3, '0')}`;
    const now = Date.now();

    const item: PhotoItem = {
      id,
      collectionNumber,
      fileName: input.fileName,
      mimeType: input.mimeType || 'image/jpeg',
      byteSize: input.byteSize || rawBytes.byteLength,
      width: preview.width,
      height: preview.height,
      originalPath: input.originalPath,
      thumbPath,
      importedAt: now,
      capturedAt: exif.capturedAt ?? now,
      exif,
      palette: preview.palette,
      albumIds: input.albumIds ? [...input.albumIds] : [],
      rating: 5,
      isMasterpiece: false,
      framingMode: snap.settings.defaultFramingMode,
      backNote: {
        ...DEFAULT_BACK_SIDE_NOTE,
        title: input.initialNote?.title !== undefined ? input.initialNote.title : '',
        ...input.initialNote,
      },
      isLivePhoto: Boolean(liveVideoPath),
      liveVideoPath,
      liveMimeType,
      storageMode: 'local_copy',
      thumbByteSize: preview.thumbBytes.byteLength,
    };

    snap.nextCollectionSeq = seq + 1;
    snap.photos.unshift(item);

    if (item.albumIds.length > 0) {
      for (const alb of snap.albums) {
        if (item.albumIds.includes(alb.id) && !alb.coverPhotoId) {
          alb.coverPhotoId = item.id;
        }
      }
    }

    await this.persist(snap);
    return structuredClone(item);
  }

  /**
   * Registers a photo in lightweight URI reference mode: only thumbnail & metadata are stored locally,
   * keeping the original photo inside the system gallery without duplicating megabytes.
   */
  async importUriRefPhoto(input: UriRefPhotoInput): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const seq = snap.nextCollectionSeq;
    const collectionNumber = `NO.${String(seq).padStart(3, '0')}`;
    const now = Date.now();

    const item: PhotoItem = {
      id: input.photoId,
      collectionNumber,
      fileName: input.fileName,
      mimeType: input.mimeType || 'image/jpeg',
      byteSize: Math.max(0, input.byteSize || 0),
      width: Math.max(1, input.width || 1200),
      height: Math.max(1, input.height || 900),
      originalPath: '',
      thumbPath: input.thumbPath,
      thumbByteSize: Math.max(0, input.thumbByteSize || 0),
      storageMode: 'uri_ref',
      sourceUri: input.sourceUri,
      liveSourceUri: input.isLivePhoto ? input.liveSourceUri || input.sourceUri : undefined,
      originalMissing: false,
      importedAt: now,
      capturedAt: input.capturedAt ?? input.exif.capturedAt ?? now,
      exif: input.exif ?? {},
      palette: input.palette,
      albumIds: input.albumIds ? [...input.albumIds] : [],
      rating: 5,
      isMasterpiece: false,
      framingMode: snap.settings.defaultFramingMode,
      backNote: {
        ...DEFAULT_BACK_SIDE_NOTE,
        title: input.initialNote?.title !== undefined ? input.initialNote.title : '',
        ...input.initialNote,
      },
      isLivePhoto: Boolean(input.isLivePhoto),
      liveMimeType: input.isLivePhoto ? input.liveMimeType || 'video/mp4' : undefined,
    };

    snap.nextCollectionSeq = seq + 1;
    snap.photos.unshift(item);

    if (item.albumIds.length > 0) {
      for (const alb of snap.albums) {
        if (item.albumIds.includes(alb.id) && !alb.coverPhotoId) {
          alb.coverPhotoId = item.id;
        }
      }
    }

    await this.persist(snap);
    return structuredClone(item);
  }

  async markOriginalMissing(photoId: string, missing: boolean): Promise<PhotoItem | null> {
    const snap = await this.loadSnapshot();
    const target = snap.photos.find((p) => p.id === photoId);
    if (!target) return null;
    if (Boolean(target.originalMissing) === missing) return structuredClone(target);
    target.originalMissing = missing;
    await this.persist(snap);
    return structuredClone(target);
  }

  async relinkPhotoSourceUri(
    photoId: string,
    patch: {
      sourceUri: string;
      fileName?: string;
      mimeType?: string;
      byteSize?: number;
      width?: number;
      height?: number;
      thumbPath?: string;
      thumbByteSize?: number;
      exif?: PhotoItem['exif'];
      palette?: [string, string, string];
      isLivePhoto?: boolean;
    }
  ): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const target = snap.photos.find((p) => p.id === photoId);
    if (!target) throw new Error(`Photo not found: ${photoId}`);
    target.storageMode = 'uri_ref';
    target.sourceUri = patch.sourceUri;
    target.originalMissing = false;
    if (patch.fileName) target.fileName = patch.fileName;
    if (patch.mimeType) target.mimeType = patch.mimeType;
    if (typeof patch.byteSize === 'number' && patch.byteSize > 0) target.byteSize = patch.byteSize;
    if (typeof patch.width === 'number' && patch.width > 0) target.width = patch.width;
    if (typeof patch.height === 'number' && patch.height > 0) target.height = patch.height;
    if (patch.thumbPath) target.thumbPath = patch.thumbPath;
    if (typeof patch.thumbByteSize === 'number') target.thumbByteSize = patch.thumbByteSize;
    if (patch.exif && Object.keys(patch.exif).length > 0) target.exif = { ...target.exif, ...patch.exif };
    if (patch.palette) target.palette = patch.palette;
    if (typeof patch.isLivePhoto === 'boolean') {
      target.isLivePhoto = patch.isLivePhoto;
      target.liveSourceUri = patch.isLivePhoto ? patch.sourceUri : undefined;
    }
    await this.persist(snap);
    return structuredClone(target);
  }

  async convertUriRefToLocalCopy(
    photoId: string,
    patch: { originalPath: string; byteSize?: number; liveVideoPath?: string; liveMimeType?: string }
  ): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const target = snap.photos.find((p) => p.id === photoId);
    if (!target) throw new Error(`Photo not found: ${photoId}`);
    target.storageMode = 'local_copy';
    target.originalPath = patch.originalPath;
    target.originalMissing = false;
    if (typeof patch.byteSize === 'number' && patch.byteSize > 0) {
      target.byteSize = patch.byteSize;
    }
    if (patch.liveVideoPath) {
      target.liveVideoPath = patch.liveVideoPath;
      target.liveMimeType = patch.liveMimeType || 'video/mp4';
    }
    await this.persist(snap);
    return structuredClone(target);
  }

  async updatePhotoNote(photoId: string, patch: Partial<BackSideNote>): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const target = snap.photos.find((p) => p.id === photoId);
    if (!target) throw new Error(`Photo not found: ${photoId}`);
    target.backNote = { ...target.backNote, ...patch };
    await this.persist(snap);
    return structuredClone(target);
  }

  async updatePhotoMeta(
    photoId: string,
    patch: Partial<Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds' | 'manualLocation'>>
  ): Promise<PhotoItem> {
    const snap = await this.loadSnapshot();
    const target = snap.photos.find((p) => p.id === photoId);
    if (!target) throw new Error(`Photo not found: ${photoId}`);
    Object.assign(target, patch);
    await this.persist(snap);
    return structuredClone(target);
  }

  async deletePhoto(photoId: string): Promise<void> {
    const snap = await this.loadSnapshot();
    const idx = snap.photos.findIndex((p) => p.id === photoId);
    if (idx < 0) return;
    const [removed] = snap.photos.splice(idx, 1);
    if (getPhotoStorageMode(removed) === 'local_copy' && removed.originalPath) {
      await this.fs.deleteFile(removed.originalPath);
    }
    if (removed.thumbPath) {
      await this.fs.deleteFile(removed.thumbPath);
    }
    if (removed.liveVideoPath) {
      await this.fs.deleteFile(removed.liveVideoPath);
    }

    for (const alb of snap.albums) {
      if (alb.photoOrder?.includes(photoId)) {
        alb.photoOrder = alb.photoOrder.filter((id) => id !== photoId);
      }
      if (alb.coverPhotoId === photoId) {
        const nextCover = snap.photos.find((p) => p.albumIds.includes(alb.id));
        alb.coverPhotoId = nextCover?.id;
      }
    }
    await this.persist(snap);
  }

  async clearSamplePhotos(): Promise<number> {
    const snap = await this.loadSnapshot();
    const samples = snap.photos.filter((p) => p.isSample);
    for (const sample of samples) {
      await this.fs.deleteFile(sample.originalPath);
      await this.fs.deleteFile(sample.thumbPath);
      if (sample.liveVideoPath) {
        await this.fs.deleteFile(sample.liveVideoPath);
      }
    }
    snap.photos = snap.photos.filter((p) => !p.isSample);
    await this.persist(snap);
    return samples.length;
  }

  async createAlbum(name: string, description = ''): Promise<Album> {
    const snap = await this.loadSnapshot();
    const album: Album = {
      id: makeId('album'),
      name: name.trim() || '未命名影集',
      description: description.trim(),
      createdAt: Date.now(),
      order: snap.albums.length,
    };
    snap.albums.push(album);
    await this.persist(snap);
    return structuredClone(album);
  }

  async updateAlbum(
    albumId: string,
    patch: Partial<Pick<Album, 'name' | 'description' | 'coverPhotoId'>>
  ): Promise<Album> {
    const snap = await this.loadSnapshot();
    const album = snap.albums.find((a) => a.id === albumId);
    if (!album) throw new Error(`Album not found: ${albumId}`);
    Object.assign(album, patch);
    await this.persist(snap);
    return structuredClone(album);
  }

  async deleteAlbum(albumId: string): Promise<void> {
    const snap = await this.loadSnapshot();
    snap.albums = snap.albums.filter((a) => a.id !== albumId);
    for (const photo of snap.photos) {
      if (photo.albumIds.includes(albumId)) {
        photo.albumIds = photo.albumIds.filter((id) => id !== albumId);
      }
    }
    await this.persist(snap);
  }

  async reorderAlbums(orderedAlbumIds: string[]): Promise<Album[]> {
    const snap = await this.loadSnapshot();
    const map = new Map(snap.albums.map((a) => [a.id, a]));
    const next: Album[] = [];
    for (const id of orderedAlbumIds) {
      const found = map.get(id);
      if (found) {
        next.push(found);
        map.delete(id);
      }
    }
    for (const remaining of map.values()) {
      next.push(remaining);
    }
    snap.albums = next.map((alb, idx) => ({ ...alb, order: idx }));
    await this.persist(snap);
    return structuredClone(snap.albums);
  }

  async reorderAlbumPhotos(albumId: string, orderedPhotoIds: string[]): Promise<Album> {
    const snap = await this.loadSnapshot();
    const album = snap.albums.find((a) => a.id === albumId);
    if (!album) throw new Error(`Album not found: ${albumId}`);
    const seen = new Set<string>();
    album.photoOrder = orderedPhotoIds.filter((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    await this.persist(snap);
    return structuredClone(album);
  }

  async saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const snap = await this.loadSnapshot();
    snap.settings = { ...snap.settings, ...patch };
    await this.persist(snap);
    return structuredClone(snap.settings);
  }

  async saveWatermarkPreset(preset: WatermarkPreset): Promise<void> {
    const snap = await this.loadSnapshot();
    const idx = snap.watermarkPresets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) {
      snap.watermarkPresets[idx] = { ...preset };
    } else {
      snap.watermarkPresets.push({ ...preset });
    }
    await this.persist(snap);
  }
}

export function getPhotoStorageMode(photo: PhotoItem): PhotoStorageMode {
  return photo.storageMode === 'uri_ref' ? 'uri_ref' : 'local_copy';
}

export interface LibraryStorageStats {
  totalCount: number;
  localCopyCount: number;
  uriRefCount: number;
  appOccupiedBytes: number;
  savedBytes: number;
}

const DEFAULT_ESTIMATED_THUMB_BYTES = 90 * 1024;

export function computeLibraryStorageStats(photos: PhotoItem[]): LibraryStorageStats {
  let localCopyCount = 0;
  let uriRefCount = 0;
  let appOccupiedBytes = 0;
  let savedBytes = 0;

  for (const p of photos) {
    const thumbBytes =
      typeof p.thumbByteSize === 'number' && p.thumbByteSize > 0
        ? p.thumbByteSize
        : DEFAULT_ESTIMATED_THUMB_BYTES;

    if (getPhotoStorageMode(p) === 'uri_ref') {
      uriRefCount += 1;
      appOccupiedBytes += thumbBytes;
      savedBytes += Math.max(0, (p.byteSize || 0) - thumbBytes);
    } else {
      localCopyCount += 1;
      appOccupiedBytes += (p.byteSize || 0) + thumbBytes;
    }
  }

  return {
    totalCount: photos.length,
    localCopyCount,
    uriRefCount,
    appOccupiedBytes,
    savedBytes,
  };
}

export function getPhotoFocalLabel(photo: PhotoItem): string | null {
  return formatFocalLengthLabel(photo.exif?.focalLengthEquivalent ?? photo.exif?.focalLength);
}

export function getPhotoFocalNumber(photo: PhotoItem): number {
  const val = photo.exif?.focalLengthEquivalent ?? photo.exif?.focalLength;
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 9999;
}

export function getEffectivePhotoCoordinates(
  photo: PhotoItem
): { latitude: number; longitude: number; isManual: boolean } | null {
  if (
    photo.manualLocation &&
    Number.isFinite(photo.manualLocation.latitude) &&
    Number.isFinite(photo.manualLocation.longitude)
  ) {
    return {
      latitude: photo.manualLocation.latitude,
      longitude: photo.manualLocation.longitude,
      isManual: true,
    };
  }
  if (
    typeof photo.exif?.latitude === 'number' &&
    Number.isFinite(photo.exif.latitude) &&
    typeof photo.exif?.longitude === 'number' &&
    Number.isFinite(photo.exif.longitude)
  ) {
    return {
      latitude: photo.exif.latitude,
      longitude: photo.exif.longitude,
      isManual: false,
    };
  }
  return null;
}

export function sortPhotos(photos: PhotoItem[], sortBy: PhotoSortBy = 'importedDesc'): PhotoItem[] {
  const copy = [...photos];
  switch (sortBy) {
    case 'importedAsc':
      return copy.sort((a, b) => (a.importedAt || 0) - (b.importedAt || 0));
    case 'capturedDesc':
      return copy.sort(
        (a, b) =>
          (b.capturedAt ?? b.exif?.capturedAt ?? b.importedAt ?? 0) -
          (a.capturedAt ?? a.exif?.capturedAt ?? a.importedAt ?? 0)
      );
    case 'capturedAsc':
      return copy.sort(
        (a, b) =>
          (a.capturedAt ?? a.exif?.capturedAt ?? a.importedAt ?? 0) -
          (b.capturedAt ?? b.exif?.capturedAt ?? b.importedAt ?? 0)
      );
    case 'ratingDesc':
      return copy.sort((a, b) => {
        if (Boolean(b.isMasterpiece) !== Boolean(a.isMasterpiece)) {
          return b.isMasterpiece ? 1 : -1;
        }
        if ((b.rating || 0) !== (a.rating || 0)) {
          return (b.rating || 0) - (a.rating || 0);
        }
        return (b.importedAt || 0) - (a.importedAt || 0);
      });
    case 'sizeDesc':
      return copy.sort((a, b) => (b.byteSize || 0) - (a.byteSize || 0));
    case 'focalAsc':
      return copy.sort((a, b) => getPhotoFocalNumber(a) - getPhotoFocalNumber(b));
    case 'importedDesc':
    default:
      return copy.sort((a, b) => (b.importedAt || 0) - (a.importedAt || 0));
  }
}

export function aggregateFacets(photos: PhotoItem[]): {
  focalLengths: string[];
  cameras: string[];
  masterpieceCount: number;
  liveCount: number;
  locatedCount: number;
} {
  const focalMap = new Map<string, number>();
  const cameraSet = new Set<string>();
  let masterpieceCount = 0;
  let liveCount = 0;
  let locatedCount = 0;

  for (const p of photos) {
    if (p.isMasterpiece) masterpieceCount += 1;
    if (p.isLivePhoto) liveCount += 1;
    if (getEffectivePhotoCoordinates(p)) locatedCount += 1;
    const fl = getPhotoFocalLabel(p);
    if (fl) {
      focalMap.set(fl, parseInt(fl, 10) || 0);
    }
    if (p.exif?.model) {
      cameraSet.add(p.exif.model);
    }
  }

  const focalLengths = Array.from(focalMap.entries())
    .sort((a, b) => a[1] - b[1])
    .map(([label]) => label);

  return {
    focalLengths,
    cameras: Array.from(cameraSet).sort(),
    masterpieceCount,
    liveCount,
    locatedCount,
  };
}

export function queryPhotos(
  photos: PhotoItem[],
  filter: GalleryFilter,
  defaultSort: PhotoSortBy = 'importedDesc',
  albums?: Album[]
): PhotoItem[] {
  const q = filter.searchQuery?.trim().toLowerCase();
  const filtered = photos.filter((p) => {
    if (filter.albumId && !p.albumIds.includes(filter.albumId)) return false;
    if (filter.onlyMasterpiece && !p.isMasterpiece) return false;
    if (filter.onlyLive && !p.isLivePhoto) return false;
    if (typeof filter.minRating === 'number' && p.rating < filter.minRating) return false;
    if (filter.focalLength && getPhotoFocalLabel(p) !== filter.focalLength) return false;
    if (filter.cameraModel && p.exif?.model !== filter.cameraModel) return false;
    if (q) {
      const hay = [
        p.backNote?.title,
        p.backNote?.content,
        p.backNote?.locationText,
        p.manualLocation?.label,
        p.exif?.model,
        p.exif?.lensModel,
        p.collectionNumber,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = sortPhotos(filtered, filter.sortBy ?? defaultSort);
  if (filter.albumId && !filter.sortBy && albums) {
    const activeAlbum = albums.find((a) => a.id === filter.albumId);
    const order = activeAlbum?.photoOrder;
    if (order && order.length > 0) {
      const rank = new Map(order.map((id, idx) => [id, idx]));
      return [...sorted].sort((a, b) => {
        const ra = rank.get(a.id);
        const rb = rank.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return 0;
      });
    }
  }
  return sorted;
}
