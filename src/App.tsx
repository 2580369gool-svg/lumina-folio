import { useEffect, useMemo, useRef, useState } from 'react';
import { AlbumManagerModal } from './components/AlbumManagerModal';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AppUpdateModal } from './components/AppUpdateModal';
import { BlindBoxModal } from './components/BlindBoxModal';
import { DarkroomSlideshow } from './components/DarkroomSlideshow';
import { DeviceAlbumPickerModal } from './components/DeviceAlbumPickerModal';
import { FloatingDock } from './components/FloatingDock';
import { GalleryHeader, type TopTab } from './components/GalleryHeader';
import { GalleryViews } from './components/GalleryViews';
import { ImmersiveViewer } from './components/ImmersiveViewer';
import { ImportRitualOverlay } from './components/ImportRitualOverlay';
import { ImportActionSheet, PermissionGuideModal } from './components/PermissionGuideModal';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { SpectrumWallView } from './components/SpectrumWallView';
import type { buildPreviewAndPalette } from './media/exif-palette';
import {
  loadPaletteCache,
  removePaletteCacheEntry,
  savePaletteCache,
  schedulePaletteExtractionBatch,
  type ColorFamily,
  type PhotoPaletteEntry,
} from './media/palette-extractor';
import { luminaMediaBridge } from './native/lumina-media';
import {
  APP_FALLBACK_VERSION,
  checkForAppUpdate,
  type ReleaseUpdateInfo,
} from './state/app-updater';
import { installGlobalBackListener } from './state/back-stack';
import { applyThemeToDocument } from './state/theme-manager';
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
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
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
  const [effectiveTheme, setEffectiveTheme] = useState<'dark' | 'light'>('dark');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const lastSectionRef = useRef<0 | 1 | 2 | 3>(0);
  const pageAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pageDeckAnim, setPageDeckAnim] = useState<{
    dir: 'forward' | 'backward';
    seq: number;
    active: boolean;
  }>({ dir: 'forward', seq: 0, active: false });
  const [blindBoxDir, setBlindBoxDir] = useState<'forward' | 'backward'>('forward');
  const [settingsDir, setSettingsDir] = useState<'forward' | 'backward'>('forward');
  const [appVersion, setAppVersion] = useState<string>(APP_FALLBACK_VERSION);
  const [pendingUpdate, setPendingUpdate] = useState<ReleaseUpdateInfo | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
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
      }, 1200);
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
  }, [activeTab, spectrumOpen]);

  const triggerPageDeckTransition = (dir: 'forward' | 'backward') => {
    if (pageAnimTimerRef.current) {
      clearTimeout(pageAnimTimerRef.current);
    }
    setPageDeckAnim((prev) => ({ dir, seq: prev.seq + 1, active: true }));
    pageAnimTimerRef.current = setTimeout(() => {
      setPageDeckAnim((prev) => ({ ...prev, active: false }));
      pageAnimTimerRef.current = null;
    }, 350);
  };

  const themePersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pageAnimTimerRef.current) clearTimeout(pageAnimTimerRef.current);
      if (themePersistTimerRef.current) clearTimeout(themePersistTimerRef.current);
    };
  }, []);

  const handleSwitchTheme = (nextMode: ThemeMode) => {
    const eff = applyThemeToDocument(nextMode, (resolved) => {
      void luminaMediaBridge.setSystemBarsAppearance(resolved);
    });
    setEffectiveTheme(eff);
    if (themePersistTimerRef.current) clearTimeout(themePersistTimerRef.current);
    themePersistTimerRef.current = setTimeout(() => {
      themePersistTimerRef.current = null;
      void store.updateSettings({ themeMode: nextMode });
    }, 90);
  };

  // Background non-blocking incremental 5-color palette extraction from small thumbnails only
  const palettesRef = useRef(palettes);
  palettesRef.current = palettes;
  useEffect(() => {
    if (!store.ready || store.snapshot.photos.length === 0) return;
    return schedulePaletteExtractionBatch(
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
  }, [store.ready, store.snapshot.photos, store.thumbUrls]);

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
    setUpdateProgress(2);
    setUpdateError(null);
    setUpdateDownloadFailed(false);
    const urls =
      pendingUpdate.candidateApkUrls && pendingUpdate.candidateApkUrls.length > 0
        ? pendingUpdate.candidateApkUrls
        : [pendingUpdate.apkUrl];
    try {
      const res = await luminaMediaBridge.downloadAndInstallUpdate(urls, (p) => {
        setUpdateProgress(p.percent);
      });
      if (res.status === 'needs_permission') {
        setUpdateDownloadFailed(false);
        setUpdateError('请先在系统设置中开启“允许安装未知应用”，返回后再次点击“立即更新”');
      } else {
        setUpdateModalOpen(false);
        showNotice('安装包已就绪，请按系统提示完成覆盖安装');
      }
    } catch {
      setUpdateDownloadFailed(true);
      setUpdateError('所有下载节点均超时或不可用，可重试、改用浏览器下载或复制链接。');
    } finally {
      setDownloadingUpdate(false);
    }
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

  const openPhotoInViewer = (photo: PhotoItem, originRect?: HeroOriginRect) => {
    setViewerOriginRect(originRect ?? null);
    const inVisible = store.visiblePhotos.some((p) => p.id === photo.id);
    if (!inVisible) {
      store.setFilter((prev) => ({ sortBy: prev.sortBy }));
    }
    setViewerPhotoId(photo.id);
  };

  const activeViewerIndex = useMemo(
    () => (viewerPhotoId ? store.visiblePhotos.findIndex((p) => p.id === viewerPhotoId) : -1),
    [viewerPhotoId, store.visiblePhotos]
  );

  return (
    <>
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

      {/* Exiting Page Card Ghost for Deck Crossfade */}
      {pageDeckAnim.active && (
        <div
          key={`ghost-${pageDeckAnim.seq}`}
          aria-hidden="true"
          className={`page-deck-ghost ${
            pageDeckAnim.dir === 'forward' ? 'is-exit-left' : 'is-exit-right'
          }`}
        />
      )}

      <main
        className={`app-shell${
          pageDeckAnim.active
            ? pageDeckAnim.dir === 'forward'
              ? ' anim-page-enter-next'
              : ' anim-page-enter-prev'
            : ''
        }`}
      >
        {!spectrumOpen && (
          <GalleryHeader
            settings={store.snapshot.settings}
            effectiveTheme={effectiveTheme}
            chromeHidden={chromeHidden}
            photoCount={store.snapshot.photos.length}
            activeTab={activeTab}
            onTabChange={(nextTab) => {
              if (nextTab !== activeTab) {
                triggerPageDeckTransition(nextTab === 'albums' ? 'forward' : 'backward');
                setActiveTab(nextTab);
              }
            }}
            viewMode={store.viewMode}
            onViewModeChange={store.setViewMode}
            filter={store.filter}
            onFilterChange={store.setFilter}
            facets={store.facets}
            albums={store.snapshot.albums}
            onStartSlideshow={() => setSlideshowOpen(true)}
            onOpenAlbumManager={() => setAlbumModalOpen(true)}
            onToggleTheme={() => {
              const nextMode: ThemeMode = effectiveTheme === 'dark' ? 'light' : 'dark';
              handleSwitchTheme(nextMode);
            }}
          />
        )}

        {store.ready && spectrumOpen && (
          <SpectrumWallView
            photos={store.snapshot.photos}
            thumbUrls={store.thumbUrls}
            palettes={palettes}
            selectedFamily={spectrumFamily}
            onSelectFamily={setSpectrumFamily}
            onSelectPhoto={openPhotoInViewer}
          />
        )}

        {store.ready && !spectrumOpen && (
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
            onTriggerImport={() => void triggerSmartImport()}
            onTriggerCamera={() => void triggerCameraCapture()}
            onLoadSamples={() => void store.loadSampleArtworks()}
            onClearSamples={() => void store.clearSamples()}
            onSelectAlbum={(albumId) => {
              store.setFilter({ ...store.filter, albumId });
              setActiveTab('gallery');
            }}
            onOpenAlbumManager={() => setAlbumModalOpen(true)}
          />
        )}
      </main>

      <FloatingDock
        activeSection={
          blindBoxOpen
            ? 'blindbox'
            : settingsOpen
              ? 'settings'
              : spectrumOpen
                ? 'spectrum'
                : 'gallery'
        }
        chromeHidden={activeViewerIndex >= 0 || chromeHidden}
        hasPhotos={store.snapshot.photos.length > 0}
        onGoGallery={() => {
          if (lastSectionRef.current !== 0) {
            triggerPageDeckTransition('backward');
            lastSectionRef.current = 0;
          }
          setSpectrumOpen(false);
          setActiveTab('gallery');
          setBlindBoxOpen(false);
          setSettingsOpen(false);
          setChromeHidden(false);
        }}
        onOpenBlindBox={() => {
          const dir = lastSectionRef.current <= 1 ? 'forward' : 'backward';
          setBlindBoxDir(dir);
          lastSectionRef.current = 1;
          setSettingsOpen(false);
          setBlindBoxOpen(true);
        }}
        onOpenImportMenu={() => setImportSheetOpen(true)}
        onOpenSpectrum={() => {
          if (lastSectionRef.current !== 2) {
            const dir = lastSectionRef.current < 2 ? 'forward' : 'backward';
            triggerPageDeckTransition(dir);
            lastSectionRef.current = 2;
          }
          setSpectrumOpen(true);
          setBlindBoxOpen(false);
          setSettingsOpen(false);
          setChromeHidden(false);
        }}
        onOpenSettings={() => {
          setSettingsDir('forward');
          lastSectionRef.current = 3;
          setBlindBoxOpen(false);
          setSettingsOpen(true);
        }}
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
            if (lastSectionRef.current !== 2) {
              triggerPageDeckTransition('forward');
              lastSectionRef.current = 2;
            }
            setSpectrumOpen(true);
            setChromeHidden(false);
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

      {/* BlindBox 5-Card Fan Shuffle Stage */}
      <BlindBoxModal
        open={blindBoxOpen}
        photos={store.snapshot.photos}
        thumbUrls={store.thumbUrls}
        transitionDir={blindBoxDir}
        onClose={() => {
          const returnSection: 0 | 2 = spectrumOpen ? 2 : 0;
          triggerPageDeckTransition(returnSection > 1 ? 'forward' : 'backward');
          lastSectionRef.current = returnSection;
          setBlindBoxOpen(false);
        }}
        onInspectInViewer={(p) => openPhotoInViewer(p)}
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
        onSelectAlbum={(albumId) => {
          store.setFilter({ ...store.filter, albumId });
          setActiveTab('gallery');
        }}
      />

      {/* Settings, Permissions, Theme/Haptics & Storage Stats */}
      <SettingsBackupModal
        open={settingsOpen}
        snapshot={store.snapshot}
        storageStats={store.storageStats}
        currentVersion={appVersion}
        checkingUpdate={checkingUpdate}
        transitionDir={settingsDir}
        onCheckUpdate={() => void handleManualCheckUpdate()}
        onClose={() => {
          const returnSection: 0 | 2 = spectrumOpen ? 2 : 0;
          triggerPageDeckTransition('backward');
          lastSectionRef.current = returnSection;
          setSettingsOpen(false);
        }}
        onUpdateSettings={store.updateSettings}
        onSwitchTheme={handleSwitchTheme}
        onNotify={showNotice}
      />

      {/* In-App Liquid Glass Update Dialog */}
      <AppUpdateModal
        open={updateModalOpen}
        currentVersion={appVersion}
        release={pendingUpdate}
        downloading={downloadingUpdate}
        downloadProgress={updateProgress}
        errorMessage={updateError}
        downloadFailed={updateDownloadFailed}
        onUpdateNow={() => void handleInstallUpdate()}
        onOpenInBrowser={handleOpenUpdateInBrowser}
        onCopyDownloadLink={handleCopyUpdateLink}
        onClose={() => setUpdateModalOpen(false)}
      />
    </>
  );
}
