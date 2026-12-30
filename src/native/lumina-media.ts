import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ExifMeta, PhotoStorageMode } from '../types/library';

export interface LuminaPermissionsStatus {
  photos: 'all' | 'limited' | 'denied';
  mediaLocation: boolean;
  camera: boolean;
  photosPermanentlyDenied?: boolean;
  cameraPermanentlyDenied?: boolean;
  isNative: boolean;
}

export interface DeviceMediaEntry {
  id: string;
  contentUri: string;
  displayName: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  bucketName: string;
  thumbnailDataUrl?: string;
  thumbFileUri?: string;
  thumbUrl?: string;
}

export interface CameraCaptureResult {
  cancelled: boolean;
  storageMode?: PhotoStorageMode;
  photoId?: string;
  sourceUri?: string;
  originalPath?: string;
  fileName?: string;
  mimeType?: string;
  byteSize?: number;
}

export interface UriRefInspectionResult {
  thumbPath: string;
  thumbByteSize: number;
  byteSize: number;
  width: number;
  height: number;
  exif: ExifMeta;
  palette: [string, string, string];
  isLivePhoto: boolean;
  capturedAt?: number;
}

export interface ResolveUriViewerResult {
  missing: boolean;
  fileUri?: string;
  byteSize?: number;
  reason?: string;
}

export interface LiveTempCacheResult {
  found: boolean;
  fileUri?: string;
  reason?: string;
}

export interface AppVersionInfo {
  versionName: string;
  versionCode: number;
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  stage?: 'probing' | 'downloading' | 'done';
  sourceIndex?: number;
  sourceCount?: number;
}

export interface DownloadAndInstallResult {
  status: 'installer_launched' | 'needs_permission';
  apkPath?: string;
  usedUrl?: string;
}

export interface SavePosterResult {
  saved: boolean;
  uri?: string;
  displayName?: string;
  relativePath?: string;
}

interface LuminaMediaNativePlugin {
  getPermissionsStatus(): Promise<LuminaPermissionsStatus>;
  requestAppPermissions(options: { scope: 'all' | 'photos' | 'camera' }): Promise<LuminaPermissionsStatus>;
  openSystemPermissionSettings(): Promise<{ opened: boolean }>;
  setSystemBarsAppearance(options: { theme: 'dark' | 'light' }): Promise<{ applied: boolean }>;
  listDevicePhotos(options: {
    limit?: number;
    offset?: number;
    bucketName?: string;
    includeThumbnails?: boolean;
  }): Promise<{
    items: DeviceMediaEntry[];
    buckets: string[];
    totalCount?: number;
    hasMore?: boolean;
  }>;
  loadDeviceThumbnails(options: {
    items: Array<{ id: string; contentUri: string }>;
  }): Promise<{ thumbs: Record<string, string> }>;
  copyUriToPrivateOriginal(options: {
    contentUri: string;
    photoId: string;
    ext: string;
  }): Promise<{ originalPath: string; byteSize: number }>;
  inspectUriForReference(options: {
    contentUri: string;
    photoId: string;
  }): Promise<UriRefInspectionResult>;
  resolveUriForViewer(options: {
    contentUri: string;
    photoId: string;
    ext?: string;
  }): Promise<ResolveUriViewerResult>;
  extractLiveVideoToTempCache(options: {
    contentUri: string;
    photoId: string;
  }): Promise<LiveTempCacheResult>;
  cleanupTempViewerCache(): Promise<{ deletedCount: number }>;
  captureWithCamera(options: { photoId: string }): Promise<CameraCaptureResult>;
  getAppVersion(): Promise<AppVersionInfo>;
  cleanupUpdateCache(): Promise<{ deletedCount: number }>;
  downloadAndInstallUpdate(options: {
    url?: string;
    urls?: string[];
    expectedSize?: number;
  }): Promise<DownloadAndInstallResult>;
  cancelUpdateDownload(): Promise<{ cancelled: boolean }>;
  openExternalUrl(options: { url: string }): Promise<{ opened: boolean }>;
  savePosterToGallery(options: {
    fileName: string;
    base64Data: string;
  }): Promise<SavePosterResult>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (progress: UpdateDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const NativePlugin = registerPlugin<LuminaMediaNativePlugin>('LuminaMedia');

export const luminaMediaBridge = {
  isNativeAvailable(): boolean {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  },

  async getPermissionsStatus(): Promise<LuminaPermissionsStatus> {
    if (!this.isNativeAvailable()) {
      return {
        photos: 'all',
        mediaLocation: true,
        camera: true,
        photosPermanentlyDenied: false,
        cameraPermanentlyDenied: false,
        isNative: false,
      };
    }
    try {
      return await NativePlugin.getPermissionsStatus();
    } catch {
      return {
        photos: 'denied',
        mediaLocation: false,
        camera: false,
        photosPermanentlyDenied: false,
        cameraPermanentlyDenied: false,
        isNative: true,
      };
    }
  },

  async requestAppPermissions(scope: 'all' | 'photos' | 'camera' = 'all'): Promise<LuminaPermissionsStatus> {
    if (!this.isNativeAvailable()) {
      return this.getPermissionsStatus();
    }
    return NativePlugin.requestAppPermissions({ scope });
  },

  async openSystemPermissionSettings(): Promise<void> {
    if (!this.isNativeAvailable()) return;
    await NativePlugin.openSystemPermissionSettings();
  },

  async setSystemBarsAppearance(theme: 'dark' | 'light'): Promise<void> {
    if (!this.isNativeAvailable()) return;
    await NativePlugin.setSystemBarsAppearance({ theme }).catch(() => undefined);
  },

  async listDevicePhotos(options?: {
    limit?: number;
    offset?: number;
    bucketName?: string;
    includeThumbnails?: boolean;
  }): Promise<{
    items: DeviceMediaEntry[];
    buckets: string[];
    totalCount?: number;
    hasMore?: boolean;
  }> {
    if (!this.isNativeAvailable()) {
      return { items: [], buckets: [], totalCount: 0, hasMore: false };
    }
    const res = await NativePlugin.listDevicePhotos(options ?? {});
    return {
      ...res,
      items: (res.items ?? []).map((item) => ({
        ...item,
        thumbUrl: item.thumbFileUri
          ? Capacitor.convertFileSrc(item.thumbFileUri)
          : item.thumbUrl || item.thumbnailDataUrl,
      })),
    };
  },

  async loadDeviceThumbnails(
    items: Array<{ id: string; contentUri: string }>
  ): Promise<Record<string, string>> {
    if (!this.isNativeAvailable() || items.length === 0) {
      return {};
    }
    try {
      const res = await NativePlugin.loadDeviceThumbnails({ items });
      const raw = res?.thumbs ?? {};
      const converted: Record<string, string> = {};
      for (const [id, fileUri] of Object.entries(raw)) {
        if (fileUri) {
          converted[id] = Capacitor.convertFileSrc(fileUri);
        }
      }
      return converted;
    } catch {
      return {};
    }
  },

  async copyUriToPrivateOriginal(
    contentUri: string,
    photoId: string,
    ext: string
  ): Promise<{ originalPath: string; byteSize: number }> {
    return NativePlugin.copyUriToPrivateOriginal({ contentUri, photoId, ext });
  },

  async inspectUriForReference(
    contentUri: string,
    photoId: string
  ): Promise<UriRefInspectionResult> {
    return NativePlugin.inspectUriForReference({ contentUri, photoId });
  },

  async resolveUriForViewer(
    contentUri: string,
    photoId: string,
    ext = 'jpg'
  ): Promise<{ missing: boolean; url?: string }> {
    if (!this.isNativeAvailable()) {
      return { missing: true };
    }
    const res = await NativePlugin.resolveUriForViewer({ contentUri, photoId, ext });
    if (res.missing || !res.fileUri) {
      return { missing: true };
    }
    return { missing: false, url: Capacitor.convertFileSrc(res.fileUri) };
  },

  async extractLiveVideoToTempCache(
    contentUri: string,
    photoId: string
  ): Promise<{ found: boolean; url?: string }> {
    if (!this.isNativeAvailable()) {
      return { found: false };
    }
    const res = await NativePlugin.extractLiveVideoToTempCache({ contentUri, photoId });
    if (!res.found || !res.fileUri) {
      return { found: false };
    }
    return { found: true, url: Capacitor.convertFileSrc(res.fileUri) };
  },

  async cleanupTempViewerCache(): Promise<{ deletedCount: number }> {
    if (!this.isNativeAvailable()) {
      return { deletedCount: 0 };
    }
    try {
      return await NativePlugin.cleanupTempViewerCache();
    } catch {
      return { deletedCount: 0 };
    }
  },

  async captureWithCamera(photoId: string): Promise<CameraCaptureResult> {
    return NativePlugin.captureWithCamera({ photoId });
  },

  async getAppVersion(): Promise<AppVersionInfo> {
    if (!this.isNativeAvailable()) {
      return { versionName: '2.2.1', versionCode: 13 };
    }
    try {
      return await NativePlugin.getAppVersion();
    } catch {
      return { versionName: '2.2.1', versionCode: 13 };
    }
  },

  async cleanupUpdateCache(): Promise<{ deletedCount: number }> {
    if (!this.isNativeAvailable()) {
      return { deletedCount: 0 };
    }
    try {
      return await NativePlugin.cleanupUpdateCache();
    } catch {
      return { deletedCount: 0 };
    }
  },

  async downloadAndInstallUpdate(
    urlOrUrls: string | string[],
    onProgress?: (progress: UpdateDownloadProgress) => void,
    expectedSize?: number
  ): Promise<DownloadAndInstallResult> {
    const candidates = (Array.isArray(urlOrUrls) ? urlOrUrls : [urlOrUrls]).filter(
      (u) => typeof u === 'string' && u.startsWith('https://')
    );
    const primaryUrl = candidates[0] || '';
    if (!primaryUrl) {
      throw new Error('无效的安装包下载地址');
    }

    if (!this.isNativeAvailable()) {
      if (typeof window !== 'undefined') {
        window.open(primaryUrl, '_blank', 'noopener,noreferrer');
      }
      return { status: 'installer_launched', usedUrl: primaryUrl };
    }

    let handle: PluginListenerHandle | null = null;
    if (onProgress) {
      handle = await NativePlugin.addListener('updateDownloadProgress', onProgress);
    }
    try {
      return await NativePlugin.downloadAndInstallUpdate({
        url: primaryUrl,
        urls: candidates,
        expectedSize: expectedSize && expectedSize > 0 ? expectedSize : undefined,
      });
    } finally {
      await handle?.remove();
    }
  },

  async cancelUpdateDownload(): Promise<void> {
    if (!this.isNativeAvailable()) return;
    await NativePlugin.cancelUpdateDownload().catch(() => undefined);
  },

  async openExternalUrl(url: string): Promise<boolean> {
    if (!url || !url.startsWith('https://')) return false;
    if (!this.isNativeAvailable()) {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
        return true;
      }
      return false;
    }
    try {
      const res = await NativePlugin.openExternalUrl({ url });
      return Boolean(res?.opened);
    } catch {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
        return true;
      }
      return false;
    }
  },

  async savePosterToGallery(fileName: string, jpegBlob: Blob): Promise<SavePosterResult> {
    const safeName = (fileName || `LuminaFolio_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!this.isNativeAvailable()) {
      if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
        const objectUrl = URL.createObjectURL(jpegBlob);
        try {
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = safeName;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } finally {
          setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
        }
      }
      return { saved: true, displayName: safeName, relativePath: 'Downloads' };
    }

    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const comma = raw.indexOf(',');
        resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
      };
      reader.onerror = () => reject(new Error('编码导出海报失败'));
      reader.readAsDataURL(jpegBlob);
    });

    return NativePlugin.savePosterToGallery({
      fileName: safeName,
      base64Data,
    });
  },
};
