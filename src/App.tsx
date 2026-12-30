import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlbumManagerModal } from './components/AlbumManagerModal';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AppUpdateModal } from './components/AppUpdateModal';
import { DarkroomSlideshow } from './components/DarkroomSlideshow';
import { DeviceAlbumPickerModal } from './components/DeviceAlbumPickerModal';
import { FloatingDock } from './components/FloatingDock';
import { GalleryHeader, type TopTab } from './components/GalleryHeader';
import { GalleryViews } from './components/GalleryViews';
import { ImmersiveViewer } from './components/ImmersiveViewer';
import { ImportRitualOverlay } from './components/ImportRitualOverlay';
import { ImportActionSheet, PermissionGuideModal } from './components/PermissionGuideModal';
import { SettingsPageView } from './components/SettingsBackupModal';
import { SpectrumWallView } from './components/SpectrumWallView';
import { TabPageTransition, type MainTabPage } from './components/TabPageTransition';
import { ViewfinderStudioModal } from './components/ViewfinderStudioModal';
import type { buildPreviewAndPalette } from './media/exif-palette';
import {
  loadPaletteCache,
  removePaletteCacheEntry,
  savePaletteCache,
  schedulePaletteExtractionBatch,
  type ColorFamily,
  type PhotoPaletteEntry,
} from './media/palette-extractor';
import { LuminaMotionRoot } from './motion/spring';
import { luminaMediaBridge } from './native/lumina-media';
import {
  APP_FALLBACK_VERSION,
  checkForAppUpdate,
  type ReleaseUpdateInfo,
} from './state/app-updater';
import { installGlobalBackListener } from './state/back-stack';
import { applyThemeToDocument, runThemeSwitch } from './state/theme-manager';
import { useLibraryStore } from './state/use-library-store';
import type { HeroOriginRect } from './state/viewer-gesture-machine';
import type { FsAdapter } from './storage/platform-fs';
import type { PhotoItem, ThemeMode } from './types/library';

export interface AppProps {
  fsOverride?: FsAdapter;
  previewOverride?: typeof buildPreviewAndPalette;
}

const DEFAULT_AMBIENT: [string, string, string] = ['#d97706', '#0369a1', '#312e81'];

export function App({ fsOverride, previewOverride }: AppProps) {
  const store = useLibraryStore(fsOverride, previewOverride);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<TopTab>('gallery');
  const [spectrumOpen, setSpectrumOpen] = useState(false);
  const [spectrumFamily, setSpectrumFamily] = useState<ColorFamily>('all');
  const [palettes, setPalettes] = useState<Record<string, PhotoPaletteEntry>>(() =>
    loadPaletteCache()
  );
  const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
  const [viewerOriginRect, setViewerOriginRect] = useState<HeroOriginRect | null>(null);
  const [viewfinderOpen, setViewfinderOpen] = useState(false);
  const [viewfinderPhotoId, setViewfinderPhotoId] = useState<string | null>(null);
  const [slideshowOpen, setSlideshowOpen] = useState(false);
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [devicePickerOpen, setDevicePickerOpen] = useState(false);
  const [relinkPhotoId, setRelinkPhotoId] = useState<string | null>(null);
  const [permGuide, setPermGuide] = useState<{ open: boolean; scope: 'photos' | 'camera' }>({
    open: false,
    scope: 'photos',
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [curatingAlbum, setCuratingAlbum] = useState(false);
  const [effectiveTheme, setEffectiveTheme] = useState<'dark' | 'light'>('dark');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string>(APP_FALLBACK_VERSION);
  const [pendingUpdate, setPendingUpdate] = useState<ReleaseUpdateInfo | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateStage, setUpdateStage] = useState<'probing' | 'downloading' | 'done'>('probing');
  const [updateDownloadedBytes, setUpdateDownloadedBytes] = useState(0);
  const [updateTotalBytes, setUpdateTotalBytes] = useState(0);
  const [updateSpeedBps, setUpdateSpeedBps] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateDownloadFailed, setUpdateDownloadFailed] = useState(false);

  useEffect(() => {
    installGlobalBackListener();
  }, []);

  // Cold-start: clean leftover update APKs & temp viewer caches + silent GitHub Releases update check
  useEffect(() => {
    let cancelled = false;
    void luminaMediaBridge.cleanupUpdateCache();
    void luminaMediaBridge.cleanupTempViewerCache();
    void luminaMediaBridge.getAppVersion().then((info) => {
      if (!cancelled && info.versionName) {
        setAppVersion(info.versionName);
      }
      if (!luminaMediaBridge.isNativeAvailable()) return;
      setTimeout(() => {
        if (cancelled) return;
        void checkForAppUpdate({ currentVersion: info.versionName }).then((res) => {
          if (cancelled) return;
          if (res.status === 'update-available') {
            setPendingUpdate(res.release);
            setUpdateError(null);
            setUpdateDownloadFailed(false);
            setUpdateModalOpen(true);
          }
        });
      }, 2500);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync Dark / Light / System Liquid Glass Theme + Native ColorOS Status/Nav Bar Icons
  useEffect(() => {
    const sync = () => {
      const eff = applyThemeToDocument(store.snapshot.settings.themeMode ?? 'dark', (resolved) => {
        void luminaMediaBridge.setSystemBarsAppearance(resolved);
      });
      setEffectiveTheme(eff);
    };
    sync();
    if (
      store.snapshot.settings.themeMode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      mq.addEventListener?.('change', sync);
      return () => mq.removeEventListener?.('change', sync);
    }
  }, [store.snapshot.settings.themeMode]);

  // Twitter / X Style Smooth Auto-Hide Header & Floating Dock (Directional Anchor Accumulator for 120Hz)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastY = window.scrollY || 0;
    let anchorY = lastY;
    let lastDir: 'up' | 'down' | null = null;
    let ticking = false;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY || 0;
        const step = y - lastY;
        lastY = y;

        if (y < 44) {
          anchorY = y;
          lastDir = null;
          setChromeHidden(false);
          return;
        }
        if (Math.abs(step) < 0.5) return;
        const dir: 'up' | 'down' = step > 0 ? 'down' : 'up';
        if (dir !== lastDir) {
          anchorY = y;
          lastDir = dir;
        }
        const deltaFromAnchor = y - anchorY;
        if (deltaFromAnchor > 26 && y > 64) {
          setChromeHidden(true);
          anchorY = y;
        } else if (deltaFromAnchor < -16) {
          setChromeHidden(false);
          anchorY = y;
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setChromeHidden(false);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  useEffect(() => {
    setChromeHidden(false);
  }, [spectrumOpen, settingsOpen]);

  useEffect(() => {
    if (!store.filter.albumId || activeTab !== 'gallery') {
      setCuratingAlbum(false);
    }
  }, [store.filter.albumId, activeTab]);

  const handleSwitchTheme = (nextMode: ThemeMode) => {
    runThemeSwitch(
      nextMode,
      (eff) => {
        setEffectiveTheme(eff);
      },
      (eff) => {
        void luminaMediaBridge.setSystemBarsAppearance(eff);
      },
      () => {
        void store.updateSettings({ themeMode: nextMode });
      }
    );
  };

  // Background non-blocking incremental 5-color palette extraction from small thumbnails only.
  // Delayed after cold start and paused while full-screen viewer is active so first-tap hero FLIP stays 120Hz.
  const palettesRef = useRef(palettes);
  palettesRef.current = palettes;
  useEffect(() => {
    if (!store.ready || store.snapshot.photos.length === 0 || viewerPhotoId) return;
    let cancelBatch: (() => void) | null = null;
    const delayTimer = setTimeout(() => {
      cancelBatch = schedulePaletteExtractionBatch(
        store.snapshot.photos,
        store.thumbUrls,
        palettesRef.current,
        (updates) => {
          setPalettes((prev) => {
            const merged = { ...prev, ...updates };
            savePaletteCache(merged);
            return merged;
          });
        }
      );
    }, 1500);
    return () => {
      clearTimeout(delayTimer);
      cancelBatch?.();
    };
  }, [store.ready, store.snapshot.photos, store.thumbUrls, viewerPhotoId]);

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const ambientPalette = useMemo<[string, string, string]>(() => {
    const lead = store.visiblePhotos[0] ?? store.snapshot.photos[0];
    return lead?.palette ?? DEFAULT_AMBIENT;
  }, [store.visiblePhotos, store.snapshot.photos]);

  const hasSamples = useMemo(
    () => store.snapshot.photos.some((p) => p.isSample),
    [store.snapshot.photos]
  );

  const handleManualCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const info = await luminaMediaBridge.getAppVersion();
      if (info.versionName) setAppVersion(info.versionName);
      const res = await checkForAppUpdate({ currentVersion: info.versionName || appVersion });
      if (res.status === 'update-available') {
        setPendingUpdate(res.release);
        setUpdateError(null);
        setUpdateDownloadFailed(false);
        setUpdateModalOpen(true);
      } else if (res.status === 'up-to-date') {
        showNotice(`当前已是最新版本 (v${res.currentVersion})`);
      } else {
        showNotice(res.message);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!pendingUpdate || downloadingUpdate) return;
    setDownloadingUpdate(true);
    setUpdateProgress(0);
    setUpdateStage('probing');
    setUpdateDownloadedBytes(0);
    setUpdateTotalBytes(pendingUpdate.apkSize || 0);
    setUpdateSpeedBps(0);
    setUpdateError(null);
    setUpdateDownloadFailed(false);
    const urls =
      pendingUpdate.candidateApkUrls && pendingUpdate.candidateApkUrls.length > 0
        ? pendingUpdate.candidateApkUrls
        : [pendingUpdate.apkUrl];
    try {
      const res = await luminaMediaBridge.downloadAndInstallUpdate(
        urls,
        (p) => {
          setUpdateProgress(p.percent);
          if (p.stage) setUpdateStage(p.stage);
          if (typeof p.downloadedBytes === 'number') setUpdateDownloadedBytes(p.downloadedBytes);
          if (typeof p.totalBytes === 'number' && p.totalBytes > 0) setUpdateTotalBytes(p.totalBytes);
          if (typeof p.speedBytesPerSec === 'number') setUpdateSpeedBps(p.speedBytesPerSec);
        },
        pendingUpdate.apkSize
      );
      if (res.status === 'needs_permission') {
        setUpdateDownloadFailed(false);
        setUpdateError('请先在系统设置中开启“允许安装未知应用”，返回后再次点击“立即更新”');
      } else {
        setUpdateModalOpen(false);
        showNotice('安装包已就绪，请按系统提示完成覆盖安装');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.includes('CANCELLED')) {
        setUpdateDownloadFailed(false);
        setUpdateError(null);
      } else {
        setUpdateDownloadFailed(true);
        setUpdateError('所有下载节点均超时或不可用，可重试、改用浏览器下载或复制链接。');
      }
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const handleCancelUpdateDownload = () => {
    void luminaMediaBridge.cancelUpdateDownload();
    setDownloadingUpdate(false);
    setUpdateError(null);
    setUpdateDownloadFailed(false);
  };

  const handleOpenUpdateInBrowser = () => {
    if (!pendingUpdate) return;
    const browserTarget =
      pendingUpdate.candidateApkUrls?.[0] || pendingUpdate.apkUrl || pendingUpdate.htmlUrl;
    if (!browserTarget) return;
    void luminaMediaBridge.openExternalUrl(browserTarget);
  };

  const handleCopyUpdateLink = () => {
    if (!pendingUpdate) return;
    const link = pendingUpdate.apkUrl || pendingUpdate.htmlUrl;
    if (!link) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(link).catch(() => undefined);
    }
    showNotice('已复制安装包下载链接');
  };

  const triggerSystemFilePicker = () => {
    fileInputRef.current?.click();
  };

  const triggerSmartImport = async () => {
    if (!luminaMediaBridge.isNativeAvailable()) {
      triggerSystemFilePicker();
      return;
    }
    let status = await luminaMediaBridge.getPermissionsStatus();
    if (status.photos === 'denied' || !status.mediaLocation) {
      status = await luminaMediaBridge.requestAppPermissions('photos');
    }
    if (status.photos === 'denied') {
      if (status.photosPermanentlyDenied) {
        setPermGuide({ open: true, scope: 'photos' });
      } else {
        showNotice('需要相册权限以无损读取原图，也可在系统设置中开启');
      }
      return;
    }
    setDevicePickerOpen(true);
  };

  const triggerCameraCapture = async () => {
    try {
      if (luminaMediaBridge.isNativeAvailable()) {
        let status = await luminaMediaBridge.getPermissionsStatus();
        if (!status.camera) {
          status = await luminaMediaBridge.requestAppPermissions('camera');
        }
        if (!status.camera) {
          if (status.cameraPermanentlyDenied) {
            setPermGuide({ open: true, scope: 'camera' });
          } else {
            showNotice('未授予相机权限，无法调起拍摄');
          }
          return;
        }
      }
      const handledNatively = await store.captureFromNativeCamera();
      if (!handledNatively) {
        cameraInputRef.current?.click();
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : '无法调起系统相机');
    }
  };

  const handleCopyColorHex = (hex: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(hex).catch(() => undefined);
    }
    showNotice(`已复制色值 ${hex}`);
  };

  const handleRemovePhotoWithCache = async (photoId: string) => {
    await store.removePhoto(photoId);
    removePaletteCacheEntry(photoId);
    setPalettes((prev) => {
      if (!(photoId in prev)) return prev;
      const next = { ...prev };
      delete next[photoId];
      return next;
    });
  };

  const visiblePhotosRef = useRef(store.visiblePhotos);
  visiblePhotosRef.current = store.visiblePhotos;
  const storeActionsRef = useRef({
    setFilter: store.setFilter,
    loadSampleArtworks: store.loadSampleArtworks,
    clearSamples: store.clearSamples,
    triggerSmartImport,
    triggerCameraCapture,
  });
  storeActionsRef.current = {
    setFilter: store.setFilter,
    loadSampleArtworks: store.loadSampleArtworks,
    clearSamples: store.clearSamples,
    triggerSmartImport,
    triggerCameraCapture,
  };

  const openPhotoInViewer = useCallback((photo: PhotoItem, originRect?: HeroOriginRect) => {
    setViewerOriginRect(originRect ?? null);
    const inVisible = visiblePhotosRef.current.some((p) => p.id === photo.id);
    if (!inVisible) {
      storeActionsRef.current.setFilter((prev) => ({ sortBy: prev.sortBy }));
    }
    setViewerPhotoId(photo.id);
  }, []);

  const handleGalleryTriggerImport = useCallback(() => {
    void storeActionsRef.current.triggerSmartImport();
  }, []);

  const handleGalleryTriggerCamera = useCallback(() => {
    void storeActionsRef.current.triggerCameraCapture();
  }, []);

  const handleGalleryLoadSamples = useCallback(() => {
    void storeActionsRef.current.loadSampleArtworks();
  }, []);

  const handleGalleryClearSamples = useCallback(() => {
    void storeActionsRef.current.clearSamples();
  }, []);

  const handleGallerySelectAlbum = useCallback((albumId: string) => {
    storeActionsRef.current.setFilter((prev) => ({ ...prev, albumId }));
    setActiveTab('gallery');
  }, []);

  const handleOpenAlbumManager = useCallback(() => {
    setAlbumModalOpen(true);
  }, []);

  const handleStartSlideshow = useCallback(() => {
    setSlideshowOpen(true);
  }, []);

  const handleToggleThemeQuick = useCallback(() => {
    const nextMode: ThemeMode = effectiveTheme === 'dark' ? 'light' : 'dark';
    handleSwitchTheme(nextMode);
  }, [effectiveTheme]);

  const handleDockGoGallery = useCallback(() => {
    const alreadyOnGallery = !spectrumOpen && !settingsOpen && !viewfinderOpen;
    setSpectrumOpen(false);
    setActiveTab('gallery');
    setViewfinderOpen(false);
    setSettingsOpen(false);
    setChromeHidden(false);
    if (alreadyOnGallery && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, [spectrumOpen, settingsOpen, viewfinderOpen]);

  const handleDockOpenViewfinder = useCallback(() => {
    setViewfinderPhotoId(visiblePhotosRef.current[0]?.id ?? store.snapshot.photos[0]?.id ?? null);
    setViewfinderOpen(true);
  }, [store.snapshot.photos]);

  const handleDockOpenImportMenu = useCallback(() => {
    setImportSheetOpen(true);
  }, []);

  const handleDockOpenSpectrum = useCallback(() => {
    setSpectrumOpen(true);
    setViewfinderOpen(false);
    setSettingsOpen(false);
    setChromeHidden(false);
  }, []);

  const handleDockOpenSettings = useCallback(() => {
    setSettingsOpen(true);
    setSpectrumOpen(false);
    setViewfinderOpen(false);
    setChromeHidden(false);
  }, []);

  const handleToggleCurateAlbum = useCallback(() => {
    setCuratingAlbum((prev) => !prev);
  }, []);

  const handleExitCurate = useCallback(() => {
    setCuratingAlbum(false);
  }, []);

  const activeCuratingAlbum = useMemo(
    () =>
      curatingAlbum && store.filter.albumId
        ? store.snapshot.albums.find((a) => a.id === store.filter.albumId) ?? null
        : null,
    [curatingAlbum, store.filter.albumId, store.snapshot.albums]
  );

  const handleReorderCuratedPhotos = useCallback(
    (orderedPhotoIds: string[]) => {
      if (!store.filter.albumId) return;
      void store.reorderAlbumPhotos(store.filter.albumId, orderedPhotoIds);
    },
    [store.filter.albumId, store.reorderAlbumPhotos]
  );

  const activeViewerIndex = useMemo(
    () => (viewerPhotoId ? store.visiblePhotos.findIndex((p) => p.id === viewerPhotoId) : -1),
    [viewerPhotoId, store.visiblePhotos]
  );

  const activeMainPage: MainTabPage = settingsOpen
    ? 'settings'
    : spectrumOpen
      ? 'spectrum'
      : 'gallery';

  const handleCloseSpectrum = useCallback(() => setSpectrumOpen(false), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <LuminaMotionRoot>
      <AmbientBackdrop palette={ambientPalette} />

      {/* Top & Bottom Progressive Edge Blur Masks while Browsing Gallery (Always Mounted for Smooth Opacity Fade) */}
      <div
        aria-hidden
        className={`edge-blur-top ${activeViewerIndex >= 0 || slideshowOpen ? 'is-hidden' : ''}`}
      />
      <div
        aria-hidden
        className={`edge-blur-bottom ${activeViewerIndex >= 0 || slideshowOpen ? 'is-hidden' : ''}`}
      />

      {/* Hidden 1:1 Original Photo + Live Photo Video Input */}
      <input
        ref={fileInputRef}
        data-testid="raw-photo-input"
        type="file"
        accept="image/*,video/mp4,video/quicktime"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void store.importFiles(e.target.files).then((res) => {
              if (res?.skippedVideosOnly) {
                showNotice('仅选择视频文件无法单独入馆，请与对应照片一同选择');
              }
            });
            e.target.value = '';
          }
        }}
      />

      {/* Hidden Web Fallback Camera Input */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void store.importFiles(e.target.files).then((res) => {
              if (res?.skippedVideosOnly) {
                showNotice('仅选择视频文件无法单独入馆，请与对应照片一同选择');
              }
            });
            e.target.value = '';
          }
        }}
      />

      {/* Busy / Toast Pill */}
      {(store.busyMessage || toastMsg) && (
        <div className="toast lg-sheet" role="status">
          {store.busyMessage && <span className="busy-ring" />}
          <span>{store.busyMessage ?? toastMsg}</span>
        </div>
      )}

      <main className="app-shell">
        <TabPageTransition
          activePage={activeMainPage}
          renderGallery={() => (
            <>
              <GalleryHeader
                settings={store.snapshot.settings}
                effectiveTheme={effectiveTheme}
                chromeHidden={chromeHidden}
                photoCount={store.snapshot.photos.length}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                viewMode={store.viewMode}
                onViewModeChange={store.setViewMode}
                filter={store.filter}
                onFilterChange={store.setFilter}
                facets={store.facets}
                albums={store.snapshot.albums}
                curatingAlbum={curatingAlbum}
                canCurateAlbum={Boolean(store.filter.albumId && store.visiblePhotos.length > 1)}
                onToggleCurateAlbum={handleToggleCurateAlbum}
                onStartSlideshow={handleStartSlideshow}
                onOpenAlbumManager={handleOpenAlbumManager}
                onToggleTheme={handleToggleThemeQuick}
              />

              {store.ready && (
                <GalleryViews
                  activeTab={activeTab}
                  allPhotosCount={store.snapshot.photos.length}
                  hasSamples={hasSamples}
                  photos={store.visiblePhotos}
                  albums={store.snapshot.albums}
                  allPhotos={store.snapshot.photos}
                  thumbUrls={store.thumbUrls}
                  viewMode={store.viewMode}
                  onSelectPhoto={openPhotoInViewer}
                  onTriggerImport={handleGalleryTriggerImport}
                  onTriggerCamera={handleGalleryTriggerCamera}
                  onLoadSamples={handleGalleryLoadSamples}
                  onClearSamples={handleGalleryClearSamples}
                  onSelectAlbum={handleGallerySelectAlbum}
                  onOpenAlbumManager={handleOpenAlbumManager}
                  curatingAlbumName={activeCuratingAlbum?.name ?? null}
                  onReorderCuratedPhotos={handleReorderCuratedPhotos}
                  onExitCurate={handleExitCurate}
                />
              )}
            </>
          )}
          renderSpectrum={() =>
            store.ready ? (
              <SpectrumWallView
                photos={store.snapshot.photos}
                thumbUrls={store.thumbUrls}
                palettes={palettes}
                selectedFamily={spectrumFamily}
                onSelectFamily={setSpectrumFamily}
                onSelectPhoto={openPhotoInViewer}
                active={activeMainPage === 'spectrum'}
                onBack={handleCloseSpectrum}
              />
            ) : null
          }
          renderSettings={() =>
            store.ready ? (
              <SettingsPageView
                open={true}
                active={activeMainPage === 'settings'}
                snapshot={store.snapshot}
                storageStats={store.storageStats}
                currentVersion={appVersion}
                checkingUpdate={checkingUpdate}
                onCheckUpdate={() => void handleManualCheckUpdate()}
                onClose={handleCloseSettings}
                onUpdateSettings={store.updateSettings}
                onSwitchTheme={handleSwitchTheme}
                onNotify={showNotice}
              />
            ) : null
          }
        />
      </main>

      <FloatingDock
        activeSection={
          viewfinderOpen
            ? 'viewfinder'
            : settingsOpen
              ? 'settings'
              : spectrumOpen
                ? 'spectrum'
                : 'gallery'
        }
        chromeHidden={activeViewerIndex >= 0 || viewfinderOpen || chromeHidden}
        hasPhotos={store.snapshot.photos.length > 0}
        onGoGallery={handleDockGoGallery}
        onOpenViewfinder={handleDockOpenViewfinder}
        onOpenImportMenu={handleDockOpenImportMenu}
        onOpenSpectrum={handleDockOpenSpectrum}
        onOpenSettings={handleDockOpenSettings}
      />

      {/* Liquid Glass "+ 入馆" Dual-Option Sheet (Album Import / Native Camera) */}
      <ImportActionSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
        onPickAlbum={() => void triggerSmartImport()}
        onTakePhoto={() => void triggerCameraCapture()}
      />

      {/* Liquid Glass Permanently-Denied Permission Guide Modal */}
      <PermissionGuideModal
        open={permGuide.open}
        scope={permGuide.scope}
        onOpenSettings={() => void luminaMediaBridge.openSystemPermissionSettings()}
        onClose={() => setPermGuide((prev) => ({ ...prev, open: false }))}
      />

      {/* Native Full-Album Picker (URI Reference Mode & Single-Photo Relink Mode) */}
      <DeviceAlbumPickerModal
        open={devicePickerOpen || Boolean(relinkPhotoId)}
        singleSelectMode={Boolean(relinkPhotoId)}
        customTitle={relinkPhotoId ? '选择新的系统相册原图以重新关联' : undefined}
        confirmLabel={relinkPhotoId ? '确认重新关联' : undefined}
        onClose={() => {
          setDevicePickerOpen(false);
          setRelinkPhotoId(null);
        }}
        onImportEntries={async (entries) => {
          if (relinkPhotoId && entries[0]) {
            const targetId = relinkPhotoId;
            setRelinkPhotoId(null);
            await store.relinkPhotoFromNativeEntry(targetId, entries[0]);
            showNotice('已重新关联系统相册原图');
          } else {
            await store.importNativeEntries(entries);
          }
        }}
        onFallbackSystemPicker={triggerSystemFilePicker}
        onPermissionPermanentlyDenied={(scope) => {
          setDevicePickerOpen(false);
          setRelinkPhotoId(null);
          setPermGuide({ open: true, scope });
        }}
      />

      {/* Confetti Cannon & Feeling Popup Ritual */}
      <ImportRitualOverlay
        ritual={store.ritual}
        thumbUrls={store.thumbUrls}
        autoPopupEnabled={store.snapshot.settings.autoPopupFeelingOnImport}
        onToggleAutoPopup={(enabled) => void store.updateSettings({ autoPopupFeelingOnImport: enabled })}
        onSaveNote={store.updateNote}
        onDismiss={() => store.setRitual(null)}
      />

      {/* Full-Screen 120Hz Immersive Viewer */}
      {activeViewerIndex >= 0 && store.visiblePhotos[activeViewerIndex] && (
        <ImmersiveViewer
          photos={store.visiblePhotos}
          currentIndex={activeViewerIndex}
          thumbUrls={store.thumbUrls}
          albums={store.snapshot.albums}
          originRect={viewerOriginRect}
          palettes={palettes}
          onChangeIndex={(nextIdx) => {
            const nextPhoto = store.visiblePhotos[nextIdx];
            if (nextPhoto) setViewerPhotoId(nextPhoto.id);
          }}
          onClose={() => {
            setViewerPhotoId(null);
            setViewerOriginRect(null);
          }}
          onLoadOriginalUrl={store.loadOriginalUrl}
          onLoadLiveVideoUrl={store.loadLiveVideoUrl}
          onUpdateMeta={store.updateMeta}
          onUpdateNote={store.updateNote}
          onDeletePhoto={handleRemovePhotoWithCache}
          onCopyColorHex={handleCopyColorHex}
          onExploreSimilarColor={(family) => {
            setViewerPhotoId(null);
            setSpectrumFamily(family);
            setSpectrumOpen(true);
            setChromeHidden(false);
          }}
          onOpenInViewfinder={(target) => {
            setViewerPhotoId(null);
            setViewerOriginRect(null);
            setViewfinderPhotoId(target.id);
            setViewfinderOpen(true);
          }}
          onRelinkOriginal={(target) => {
            if (luminaMediaBridge.isNativeAvailable()) {
              setRelinkPhotoId(target.id);
            } else {
              showNotice('请在手机端相册中选择原图进行重新关联');
            }
          }}
          onLockAsLocalCopy={async (target) => {
            const ok = await store.lockPhotoAsLocalCopy(target);
            if (ok) {
              showNotice('已私密锁存至本机馆藏，系统相册删除不受影响');
            } else {
              showNotice('当前环境不支持私密锁存，请在手机端操作');
            }
            return ok;
          }}
        />
      )}

      {/* Viewfinder Poster Studio (机背取景印相) */}
      <ViewfinderStudioModal
        open={viewfinderOpen}
        photos={store.snapshot.photos}
        initialPhotoId={viewfinderPhotoId}
        thumbUrls={store.thumbUrls}
        palettes={palettes}
        onLoadOriginalUrl={store.loadOriginalUrl}
        onClose={() => setViewfinderOpen(false)}
        onNotify={showNotice}
      />

      {/* 4-Effect Darkroom Slideshow */}
      <DarkroomSlideshow
        open={slideshowOpen}
        photos={store.visiblePhotos.length > 0 ? store.visiblePhotos : store.snapshot.photos}
        thumbUrls={store.thumbUrls}
        intervalSec={store.snapshot.settings.slideshowIntervalSec}
        initialStyle={store.snapshot.settings.slideshowStyle ?? 'kenburns'}
        onChangeStyle={(st) => void store.updateSettings({ slideshowStyle: st })}
        onClose={() => setSlideshowOpen(false)}
      />

      {/* Topic Album Manager */}
      <AlbumManagerModal
        open={albumModalOpen}
        albums={store.snapshot.albums}
        photos={store.snapshot.photos}
        onClose={() => setAlbumModalOpen(false)}
        onCreateAlbum={store.createAlbum}
        onDeleteAlbum={store.removeAlbum}
        onReorderAlbums={store.reorderAlbums}
        onSelectAlbum={(albumId) => {
          store.setFilter({ ...store.filter, albumId });
          setActiveTab('gallery');
          setSpectrumOpen(false);
          setSettingsOpen(false);
        }}
      />

      {/* In-App Liquid Glass Update Dialog */}
      <AppUpdateModal
        open={updateModalOpen}
        currentVersion={appVersion}
        release={pendingUpdate}
        downloading={downloadingUpdate}
        downloadProgress={updateProgress}
        downloadStage={updateStage}
        downloadedBytes={updateDownloadedBytes}
        totalBytes={updateTotalBytes}
        speedBytesPerSec={updateSpeedBps}
        errorMessage={updateError}
        downloadFailed={updateDownloadFailed}
        onUpdateNow={() => void handleInstallUpdate()}
        onCancelDownload={handleCancelUpdateDownload}
        onOpenInBrowser={handleOpenUpdateInBrowser}
        onCopyDownloadLink={handleCopyUpdateLink}
        onClose={() => setUpdateModalOpen(false)}
      />
    </LuminaMotionRoot>
  );
}
