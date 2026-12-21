import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { uint8ToBase64 } from '../storage/platform-fs';

export const DEVICE_EXPORT_FOLDER = 'LuminaFolio';

export interface DeviceFileSink {
  write(chunk: Uint8Array): Promise<void>;
  finish(): Promise<{ displayPath: string; uri?: string }>;
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function isNative(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

/**
 * Streams arbitrary-size binary output (multi-GB backup ZIPs, full-res watermark exports)
 * to the phone's public Documents/LuminaFolio folder in 3 MB base64 slices so that the
 * WebView never has to hold a giant base64 string in memory.
 */
export function createDeviceFileSink(fileName: string, mimeType: string): DeviceFileSink {
  const FLUSH_BYTES = 3 * 1024 * 1024;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;

  if (isNative()) {
    const path = `${DEVICE_EXPORT_FOLDER}/${fileName}`;
    let started = false;

    const flush = async () => {
      if (pendingBytes === 0 && started) return;
      const merged = concatChunks(pending, pendingBytes);
      pending = [];
      pendingBytes = 0;
      const data = uint8ToBase64(merged);
      if (!started) {
        await Filesystem.writeFile({ path, directory: Directory.Documents, data, recursive: true });
        started = true;
      } else if (data.length > 0) {
        await Filesystem.appendFile({ path, directory: Directory.Documents, data });
      }
    };

    return {
      async write(chunk) {
        pending.push(chunk);
        pendingBytes += chunk.byteLength;
        if (pendingBytes >= FLUSH_BYTES) await flush();
      },
      async finish() {
        await flush();
        let uri: string | undefined;
        try {
          uri = (await Filesystem.getUri({ path, directory: Directory.Documents })).uri;
        } catch {
          uri = undefined;
        }
        return { displayPath: `Documents/${path}`, uri };
      },
    };
  }

  return {
    async write(chunk) {
      pending.push(chunk);
      pendingBytes += chunk.byteLength;
    },
    async finish() {
      const merged = concatChunks(pending, pendingBytes);
      pending = [];
      pendingBytes = 0;
      const blob = new Blob([merged.buffer as ArrayBuffer], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { displayPath: fileName };
    },
  };
}

export async function saveBlobToDevice(
  blob: Blob,
  fileName: string,
  options?: { openShareSheet?: boolean }
): Promise<string> {
  const sink = createDeviceFileSink(fileName, blob.type || 'application/octet-stream');
  const buf = new Uint8Array(await blob.arrayBuffer());
  const SLICE = 3 * 1024 * 1024;
  for (let i = 0; i < buf.byteLength; i += SLICE) {
    await sink.write(buf.subarray(i, Math.min(buf.byteLength, i + SLICE)));
  }
  const result = await sink.finish();
  if (options?.openShareSheet && isNative() && result.uri) {
    try {
      await Share.share({ title: fileName, url: result.uri, dialogTitle: '保存或分享这张作品' });
    } catch {
      // User dismissed the share sheet — the file is already saved.
    }
  }
  return result.displayPath;
}

export function timestampForFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}
