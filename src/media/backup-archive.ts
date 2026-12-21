import { strFromU8, strToU8, unzipSync, Zip, ZipPassThrough } from 'fflate';
import { LIBRARY_METADATA_PATH } from '../storage/library-repo';
import type { FsAdapter } from '../storage/platform-fs';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WATERMARK_PRESETS,
  type LibrarySnapshot,
} from '../types/library';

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

export async function restoreLibraryZip(
  fs: FsAdapter,
  zipBytes: Uint8Array,
  mode: 'replace' | 'merge' = 'replace',
  onProgress?: (pct: number) => void
): Promise<LibrarySnapshot> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zipBytes);
  } catch {
    throw new Error('Invalid backup archive: corrupted ZIP format');
  }

  const metaBytes = entries[LIBRARY_METADATA_PATH];
  if (!metaBytes) {
    throw new Error('Invalid backup archive: missing metadata/library.json');
  }

  let incoming: LibrarySnapshot;
  try {
    incoming = JSON.parse(strFromU8(metaBytes)) as LibrarySnapshot;
  } catch {
    throw new Error('Invalid backup archive: malformed metadata/library.json');
  }

  if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.photos)) {
    throw new Error('Invalid backup archive: invalid library schema');
  }

  // Atomic pre-flight verification: ensure EVERY referenced original binary exists in the ZIP
  for (const photo of incoming.photos) {
    const cleanOrig = photo.originalPath?.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanOrig || !entries[cleanOrig]) {
      throw new Error(`Invalid backup archive: missing original photo binary ${cleanOrig}`);
    }
  }

  onProgress?.(15);

  const existing = await fs.readJson<LibrarySnapshot>(LIBRARY_METADATA_PATH);

  // Write all verified binaries into FsAdapter
  const total = incoming.photos.length;
  for (let i = 0; i < total; i++) {
    const photo = incoming.photos[i];
    const origKey = photo.originalPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const thumbKey = photo.thumbPath.replace(/\\/g, '/').replace(/^\/+/, '');

    await fs.writeBinary(origKey, entries[origKey]);
    const thumbData = entries[thumbKey] ?? entries[origKey];
    await fs.writeBinary(thumbKey, thumbData);

    onProgress?.(Math.min(92, Math.round(15 + ((i + 1) / Math.max(1, total)) * 75)));
  }

  let finalSnapshot: LibrarySnapshot;

  if (mode === 'replace' || !existing) {
    // Purge old orphaned binaries not present in incoming snapshot
    if (existing && Array.isArray(existing.photos)) {
      const incomingPaths = new Set<string>();
      for (const p of incoming.photos) {
        incomingPaths.add(p.originalPath);
        incomingPaths.add(p.thumbPath);
      }
      for (const oldP of existing.photos) {
        if (!incomingPaths.has(oldP.originalPath)) {
          await fs.deleteFile(oldP.originalPath);
        }
        if (!incomingPaths.has(oldP.thumbPath)) {
          await fs.deleteFile(oldP.thumbPath);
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
    for (const p of incoming.photos) {
      photoMap.set(p.id, p);
    }
    const albumMap = new Map((existing.albums ?? []).map((a) => [a.id, a]));
    for (const a of incoming.albums ?? []) {
      albumMap.set(a.id, a);
    }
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
  onProgress?.(100);
  return finalSnapshot;
}
