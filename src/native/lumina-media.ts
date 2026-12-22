import { Capacitor, registerPlugin } from '@capacitor/core';

export interface LuminaPermissionsStatus {
  photos: 'all' | 'limited' | 'denied';
  mediaLocation: boolean;
  camera: boolean;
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
}

export interface CameraCaptureResult {
  cancelled: boolean;
  photoId?: string;
  originalPath?: string;
  fileName?: string;
  mimeType?: string;
  byteSize?: number;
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
  }): Promise<{ items: DeviceMediaEntry[]; buckets: string[] }>;
  copyUriToPrivateOriginal(options: {
    contentUri: string;
    photoId: string;
    ext: string;
  }): Promise<{ originalPath: string; byteSize: number }>;
  captureWithCamera(options: { photoId: string }): Promise<CameraCaptureResult>;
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
        isNative: false,
      };
    }
    try {
      return await NativePlugin.getPermissionsStatus();
    } catch {
      return { photos: 'denied', mediaLocation: false, camera: false, isNative: true };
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
  }): Promise<{ items: DeviceMediaEntry[]; buckets: string[] }> {
    if (!this.isNativeAvailable()) {
      return { items: [], buckets: [] };
    }
    return NativePlugin.listDevicePhotos(options ?? {});
  },

  async copyUriToPrivateOriginal(
    contentUri: string,
    photoId: string,
    ext: string
  ): Promise<{ originalPath: string; byteSize: number }> {
    return NativePlugin.copyUriToPrivateOriginal({ contentUri, photoId, ext });
  },

  async captureWithCamera(photoId: string): Promise<CameraCaptureResult> {
    return NativePlugin.captureWithCamera({ photoId });
  },
};
