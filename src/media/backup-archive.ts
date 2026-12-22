import {
  AsyncUnzipInflate,
  strFromU8,
  strToU8,
  Unzip,
  UnzipPassThrough,
  Zip,
  ZipPassThrough,
} from 'fflate';
import { LIBRARY_METADATA_PATH } from '../storage/library-repo';
import type { FsAdapter } from '../storage/platform-fs';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WATERMARK_PRESETS,
  type LibrarySnapshot,
} from '../types/library';

const STAGING_PREFIX = '_restore_staging';

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function isSafeArchiveMediaPath(p: unknown, expectedDir: 'originals' | 'thumbs' | 'live'): p is string {
  if (typeof p !== 'string') return false;
  const clean = p.replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.includes('..') || clean.includes('//')) return false;
  const regex =
    expectedDir === 'originals'
      ? /^originals\/[A-Za-z0-9._-]+$/
      : expectedDir === 'thumbs'
        ? /^thumbs\/[A-Za-z0-9._-]+$/
        : /^live\/[A-Za-z0-9._-]+$/;
  return regex.test(clean);
}

export async function exportLibraryZip(
  fs: FsAdapter,
  snapshot: LibrarySnapshot,
  onProgress?: (pct: number) => void
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  await streamLibraryZip(
    fs,
    snapshot,
    async (chunk) => {
      chunks.push(chunk);
    },
    onProgress
  );
  return concatChunks(chunks);
}

/**
 * Streams the STORE-mode backup ZIP chunk-by-chunk into an async sink (e.g. a device file),
 * flushing after every photo so a library of several GB never has to sit in memory at once.
 */
export async function streamLibraryZip(
  fs: FsAdapter,
  snapshot: LibrarySnapshot,
  sink: (chunk: Uint8Array) => Promise<void>,
  onProgress?: (pct: number) => void
): Promise<void> {
  let buffered: Uint8Array[] = [];
  let zipErr: Error | null = null;

  const zip = new Zip((err, data) => {
    if (err) {
      zipErr = err;
      return;
    }
    buffered.push(data);
  });

  const flush = async () => {
    const toWrite = buffered;
    buffered = [];
    for (const c of toWrite) {
      await sink(c);
    }
  };

  const addStoreEntry = (entryPath: string, bytes: Uint8Array) => {
    const cleanPath = entryPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const entry = new ZipPassThrough(cleanPath);
    zip.add(entry);
    entry.push(bytes, true);
  };

  onProgress?.(5);
  addStoreEntry(LIBRARY_METADATA_PATH, strToU8(JSON.stringify(snapshot, null, 2)));
  await flush();

  const totalPhotos = snapshot.photos.length;
  for (let i = 0; i < totalPhotos; i++) {
    const photo = snapshot.photos[i];
    const origBytes = await fs.readBinary(photo.originalPath);
    addStoreEntry(photo.originalPath, origBytes);

    try {
      const thumbBytes = await fs.readBinary(photo.thumbPath);
      addStoreEntry(photo.thumbPath, thumbBytes);
    } catch {
      // If thumb is missing, restore fallback can reuse original
    }

    if (photo.liveVideoPath) {
      try {
        const liveBytes = await fs.readBinary(photo.liveVideoPath);
        addStoreEntry(photo.liveVideoPath, liveBytes);
      } catch {
        // Ignore if live video missing
      }
    }

    await flush();
    if (zipErr) throw zipErr;
    const pct = Math.min(98, Math.round(10 + ((i + 1) / Math.max(1, totalPhotos)) * 88));
    onProgress?.(pct);
  }

  zip.end();
  await flush();
  if (zipErr) throw zipErr;

  onProgress?.(100);
}

/**
 * Memory-safe streaming ZIP restore: extracts entries incrementally one file at a time into
 * a temporary staging prefix (`_restore_staging/*`) before validating `metadata/library.json`
 * and every referenced photo path. If any integrity or path-safety check fails, staged files
 * are deleted and existing user photos remain 100% untouched.
 */
export async function restoreLibraryZipStream(
  fs: FsAdapter,
  zipChunks: AsyncIterable<Uint8Array>,
  totalZipBytes = 0,
  mode: 'replace' | 'merge' = 'replace',
  onProgress?: (pct: number) => void
): Promise<LibrarySnapshot> {
  const stagedKeys = new Set<string>();
  let metaChunks: Uint8Array[] | null = null;
  const pendingWrites: Promise<void>[] = [];
  let streamError: Error | null = null;

  const cleanupStaging = async () => {
    for (const key of stagedKeys) {
      await fs.deleteFile(`${STAGING_PREFIX}/${key}`).catch(() => undefined);
    }
  };

  try {
    const unzipper = new Unzip();
    unzipper.register(UnzipPassThrough);
    unzipper.register(AsyncUnzipInflate);

    unzipper.onfile = (file) => {
      const cleanName = file.name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (cleanName === LIBRARY_METADATA_PATH) {
        const parts: Uint8Array[] = [];
        file.ondata = (err, dat, final) => {
          if (err) {
            streamError = err;
            return;
          }
          parts.push(dat);
          if (final) metaChunks = parts;
        };
        file.start();
        return;
      }

      if (
        isSafeArchiveMediaPath(cleanName, 'originals') ||
        isSafeArchiveMediaPath(cleanName, 'thumbs') ||
        isSafeArchiveMediaPath(cleanName, 'live')
      ) {
        const fileParts: Uint8Array[] = [];
        file.ondata = (err, dat, final) => {
          if (err) {
            streamError = err;
            return;
          }
          fileParts.push(dat);
          if (final) {
            const full = concatChunks(fileParts);
            fileParts.length = 0;
            stagedKeys.add(cleanName);
            pendingWrites.push(fs.writeBinary(`${STAGING_PREFIX}/${cleanName}`, full));
          }
        };
        file.start();
      }
    };

    let bytesRead = 0;
    for await (const chunk of zipChunks) {
      unzipper.push(chunk, false);
      if (streamError) throw streamError;
      if (pendingWrites.length > 0) {
        await Promise.all(pendingWrites.splice(0, pendingWrites.length));
      }
      bytesRead += chunk.byteLength;
      if (totalZipBytes > 0) {
        onProgress?.(Math.min(60, Math.round((bytesRead / totalZipBytes) * 58)));
      }
    }
    unzipper.push(new Uint8Array(0), true);
    if (streamError) throw streamError;
    if (pendingWrites.length > 0) {
      await Promise.all(pendingWrites.splice(0, pendingWrites.length));
    }

    if (!metaChunks) {
      throw new Error('Invalid backup archive: missing metadata/library.json');
    }

    let incoming: LibrarySnapshot;
    try {
      incoming = JSON.parse(strFromU8(concatChunks(metaChunks))) as LibrarySnapshot;
    } catch {
      throw new Error('Invalid backup archive: malformed metadata/library.json');
    }

    if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.photos)) {
      throw new Error('Invalid backup archive: invalid library schema');
    }

    // Strict atomic pre-flight validation of every photo object & path BEFORE committing
    for (const photo of incoming.photos) {
      if (!photo || typeof photo !== 'object' || typeof photo.id !== 'string' || !photo.id) {
        throw new Error('Invalid backup archive: malformed photo entry');
      }
      if (!isSafeArchiveMediaPath(photo.originalPath, 'originals')) {
        throw new Error(`Invalid backup archive: unsafe originalPath ${String(photo.originalPath)}`);
      }
      if (!isSafeArchiveMediaPath(photo.thumbPath, 'thumbs')) {
        throw new Error(`Invalid backup archive: unsafe thumbPath ${String(photo.thumbPath)}`);
      }
      if (photo.liveVideoPath !== undefined && photo.liveVideoPath !== null) {
        if (!isSafeArchiveMediaPath(photo.liveVideoPath, 'live')) {
          throw new Error(`Invalid backup archive: unsafe liveVideoPath ${String(photo.liveVideoPath)}`);
        }
      }
      const cleanOrig = photo.originalPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!stagedKeys.has(cleanOrig)) {
        throw new Error(`Invalid backup archive: missing original photo binary ${cleanOrig}`);
      }
    }

    const existing = await fs.readJson<LibrarySnapshot>(LIBRARY_METADATA_PATH);

    // Promote verified binaries from staging to live locations one photo at a time
    const total = incoming.photos.length;
    for (let i = 0; i < total; i++) {
      const photo = incoming.photos[i];
      const origKey = photo.originalPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const thumbKey = photo.thumbPath.replace(/\\/g, '/').replace(/^\/+/, '');

      const origBytes = await fs.readBinary(`${STAGING_PREFIX}/${origKey}`);
      await fs.writeBinary(origKey, origBytes);
      await fs.deleteFile(`${STAGING_PREFIX}/${origKey}`);
      stagedKeys.delete(origKey);

      if (stagedKeys.has(thumbKey)) {
        const thumbBytes = await fs.readBinary(`${STAGING_PREFIX}/${thumbKey}`);
        await fs.writeBinary(thumbKey, thumbBytes);
        await fs.deleteFile(`${STAGING_PREFIX}/${thumbKey}`);
        stagedKeys.delete(thumbKey);
      } else {
        await fs.writeBinary(thumbKey, origBytes);
      }

      photo.originalPath = origKey;
      photo.thumbPath = thumbKey;
      if (photo.liveVideoPath) {
        const liveKey = photo.liveVideoPath.replace(/\\/g, '/').replace(/^\/+/, '');
        if (stagedKeys.has(liveKey)) {
          const liveBytes = await fs.readBinary(`${STAGING_PREFIX}/${liveKey}`);
          await fs.writeBinary(liveKey, liveBytes);
          await fs.deleteFile(`${STAGING_PREFIX}/${liveKey}`);
          stagedKeys.delete(liveKey);
          photo.liveVideoPath = liveKey;
          photo.isLivePhoto = true;
        } else {
          photo.liveVideoPath = undefined;
          photo.isLivePhoto = false;
        }
      }
      onProgress?.(Math.min(95, Math.round(62 + ((i + 1) / Math.max(1, total)) * 32)));
    }

    let finalSnapshot: LibrarySnapshot;
    if (mode === 'replace' || !existing) {
      if (existing && Array.isArray(existing.photos)) {
        const incomingPaths = new Set<string>();
        for (const p of incoming.photos) {
          incomingPaths.add(p.originalPath);
          incomingPaths.add(p.thumbPath);
          if (p.liveVideoPath) incomingPaths.add(p.liveVideoPath);
        }
        for (const oldP of existing.photos) {
          if (!incomingPaths.has(oldP.originalPath)) {
            await fs.deleteFile(oldP.originalPath);
          }
          if (!incomingPaths.has(oldP.thumbPath)) {
            await fs.deleteFile(oldP.thumbPath);
          }
          if (oldP.liveVideoPath && !incomingPaths.has(oldP.liveVideoPath)) {
            await fs.deleteFile(oldP.liveVideoPath);
          }
        }
      }

      finalSnapshot = {
        version: incoming.version ?? 1,
        nextCollectionSeq: incoming.nextCollectionSeq ?? incoming.photos.length + 1,
        photos: incoming.photos,
        albums: Array.isArray(incoming.albums) ? incoming.albums : [],
        watermarkPresets:
          Array.isArray(incoming.watermarkPresets) && incoming.watermarkPresets.length > 0
            ? incoming.watermarkPresets
            : DEFAULT_WATERMARK_PRESETS.map((p) => ({ ...p })),
        settings: { ...DEFAULT_APP_SETTINGS, ...(incoming.settings ?? {}) },
      };
    } else {
      const photoMap = new Map(existing.photos.map((p) => [p.id, p]));
      for (const p of incoming.photos) photoMap.set(p.id, p);
      const albumMap = new Map((existing.albums ?? []).map((a) => [a.id, a]));
      for (const a of incoming.albums ?? []) albumMap.set(a.id, a);
      const mergedPhotos = Array.from(photoMap.values()).sort((a, b) => b.importedAt - a.importedAt);
      finalSnapshot = {
        version: 1,
        nextCollectionSeq: Math.max(
          existing.nextCollectionSeq ?? 1,
          incoming.nextCollectionSeq ?? 1,
          mergedPhotos.length + 1
        ),
        photos: mergedPhotos,
        albums: Array.from(albumMap.values()),
        watermarkPresets: existing.watermarkPresets?.length
          ? existing.watermarkPresets
          : DEFAULT_WATERMARK_PRESETS.map((p) => ({ ...p })),
        settings: { ...DEFAULT_APP_SETTINGS, ...existing.settings },
      };
    }

    await fs.writeJson(LIBRARY_METADATA_PATH, finalSnapshot);
    await cleanupStaging();
    onProgress?.(100);
    return finalSnapshot;
  } catch (err) {
    await cleanupStaging();
    if (err instanceof Error && /invalid backup/i.test(err.message)) {
      throw err;
    }
    throw new Error(
      `Invalid backup archive: ${err instanceof Error ? err.message : 'corrupted ZIP stream'}`
    );
  }
}

export async function restoreLibraryZip(
  fs: FsAdapter,
  zipBytes: Uint8Array,
  mode: 'replace' | 'merge' = 'replace',
  onProgress?: (pct: number) => void
): Promise<LibrarySnapshot> {
  const CHUNK = 512 * 1024;
  async function* sliceGenerator() {
    if (zipBytes.byteLength === 0) {
      throw new Error('Invalid backup archive: empty ZIP');
    }
    // Quick PK zip magic header check so non-ZIP garbage throws immediately
    if (zipBytes.byteLength < 4 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
      throw new Error('Invalid backup archive: corrupted ZIP header');
    }
    for (let i = 0; i < zipBytes.byteLength; i += CHUNK) {
      yield zipBytes.subarray(i, Math.min(zipBytes.byteLength, i + CHUNK));
    }
  }
  return restoreLibraryZipStream(fs, sliceGenerator(), zipBytes.byteLength, mode, onProgress);
}
