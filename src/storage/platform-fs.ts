import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export interface FsAdapter {
  writeBinary(relPath: string, data: Uint8Array): Promise<void>;
  readBinary(relPath: string): Promise<Uint8Array>;
  readObjectUrl(relPath: string, mimeType: string): Promise<string>;
  deleteFile(relPath: string): Promise<void>;
  writeJson<T>(relPath: string, value: T): Promise<void>;
  readJson<T>(relPath: string): Promise<T | null>;
}

function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...sub));
  }
  return btoa(chunks.join(''));
}

export function base64ToUint8(b64Input: string): Uint8Array {
  const commaIdx = b64Input.indexOf(',');
  const clean = commaIdx >= 0 ? b64Input.slice(commaIdx + 1) : b64Input;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function createMemoryFsAdapter(): FsAdapter {
  const store = new Map<string, Uint8Array>();

  return {
    async writeBinary(relPath, data) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      store.set(normalizeRelPath(relPath), copy);
    },
    async readBinary(relPath) {
      const found = store.get(normalizeRelPath(relPath));
      if (!found) {
        throw new Error(`File not found: ${relPath}`);
      }
      const copy = new Uint8Array(found.byteLength);
      copy.set(found);
      return copy;
    },
    async readObjectUrl(relPath, mimeType) {
      const bytes = await this.readBinary(relPath);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: mimeType,
      });
      return URL.createObjectURL(blob);
    },
    async deleteFile(relPath) {
      store.delete(normalizeRelPath(relPath));
    },
    async writeJson(relPath, value) {
      const encoded = new TextEncoder().encode(JSON.stringify(value));
      await this.writeBinary(relPath, encoded);
    },
    async readJson<T>(relPath: string): Promise<T | null> {
      const key = normalizeRelPath(relPath);
      const found = store.get(key);
      if (!found) return null;
      return JSON.parse(new TextDecoder().decode(found)) as T;
    },
  };
}

export function createBrowserIndexedDbFsAdapter(dbName = 'lumina-folio-fs-v1'): FsAdapter {
  const storeName = 'files';

  function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
  }

  return {
    async writeBinary(relPath, data) {
      const db = await openDb();
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(copy, normalizeRelPath(relPath));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB write failed'));
        };
      });
    },
    async readBinary(relPath) {
      const db = await openDb();
      const key = normalizeRelPath(relPath);
      return new Promise<Uint8Array>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => {
          db.close();
          const res = req.result;
          if (!res) {
            reject(new Error(`File not found in IndexedDB: ${key}`));
            return;
          }
          if (res instanceof Uint8Array) {
            const copy = new Uint8Array(res.byteLength);
            copy.set(res);
            resolve(copy);
          } else if (res instanceof ArrayBuffer) {
            resolve(new Uint8Array(res));
          } else if (ArrayBuffer.isView(res)) {
            resolve(new Uint8Array(res.buffer, res.byteOffset, res.byteLength));
          } else {
            reject(new Error(`Unexpected binary payload for ${key}`));
          }
        };
        req.onerror = () => {
          db.close();
          reject(req.error ?? new Error(`IndexedDB read failed: ${key}`));
        };
      });
    },
    async readObjectUrl(relPath, mimeType) {
      const bytes = await this.readBinary(relPath);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: mimeType,
      });
      return URL.createObjectURL(blob);
    },
    async deleteFile(relPath) {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(normalizeRelPath(relPath));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB delete failed'));
        };
      });
    },
    async writeJson(relPath, value) {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      await this.writeBinary(relPath, bytes);
    },
    async readJson<T>(relPath: string): Promise<T | null> {
      try {
        const bytes = await this.readBinary(relPath);
        return JSON.parse(new TextDecoder().decode(bytes)) as T;
      } catch {
        return null;
      }
    },
  };
}

export function createCapacitorFsAdapter(): FsAdapter {
  return {
    async writeBinary(relPath, data) {
      const path = normalizeRelPath(relPath);
      await Filesystem.writeFile({
        path,
        directory: Directory.Data,
        data: uint8ToBase64(data),
        recursive: true,
      });
    },
    async readBinary(relPath) {
      const path = normalizeRelPath(relPath);
      const res = await Filesystem.readFile({
        path,
        directory: Directory.Data,
      });
      if (typeof res.data === 'string') {
        return base64ToUint8(res.data);
      }
      const buf = await res.data.arrayBuffer();
      return new Uint8Array(buf);
    },
    async readObjectUrl(relPath, mimeType) {
      const path = normalizeRelPath(relPath);
      try {
        const uriRes = await Filesystem.getUri({
          path,
          directory: Directory.Data,
        });
        if (uriRes?.uri) {
          return Capacitor.convertFileSrc(uriRes.uri);
        }
      } catch {
        // Fallback to blob URL below
      }
      const bytes = await this.readBinary(path);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: mimeType,
      });
      return URL.createObjectURL(blob);
    },
    async deleteFile(relPath) {
      const path = normalizeRelPath(relPath);
      try {
        await Filesystem.deleteFile({
          path,
          directory: Directory.Data,
        });
      } catch {
        // Ignore deleting already absent file
      }
    },
    async writeJson(relPath, value) {
      const path = normalizeRelPath(relPath);
      await Filesystem.writeFile({
        path,
        directory: Directory.Data,
        data: JSON.stringify(value),
        encoding: Encoding.UTF8,
        recursive: true,
      });
    },
    async readJson<T>(relPath: string): Promise<T | null> {
      const path = normalizeRelPath(relPath);
      try {
        const res = await Filesystem.readFile({
          path,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
        });
        const text = typeof res.data === 'string' ? res.data : await res.data.text();
        return JSON.parse(text) as T;
      } catch {
        return null;
      }
    },
  };
}

export function getDefaultFsAdapter(): FsAdapter {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    return createCapacitorFsAdapter();
  }
  return createBrowserIndexedDbFsAdapter();
}
