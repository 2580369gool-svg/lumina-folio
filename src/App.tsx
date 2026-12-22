import { useEffect, useMemo, useRef, useState } from 'react';
import { AlbumManagerModal } from './components/AlbumManagerModal';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { BlindBoxModal } from './components/BlindBoxModal';
import { DarkroomSlideshow } from './components/DarkroomSlideshow';
import { DeviceAlbumPickerModal } from './components/DeviceAlbumPickerModal';
import { FloatingDock } from './components/FloatingDock';
import { FootprintMapView } from './components/FootprintMapView';
import { GalleryHeader, type TopTab } from './components/GalleryHeader';
import { GalleryViews } from './components/GalleryViews';
import { ImmersiveViewer } from './components/ImmersiveViewer';
import { ImportRitualOverlay } from './components/ImportRitualOverlay';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { WatermarkStudioModal } from './components/WatermarkStudioModal';
import type { buildPreviewAndPalette } from './media/exif-palette';
import { luminaMediaBridge } from './native/lumina-media';
import { installGlobalBackListener } from './state/back-stack';
import { applyThemeToDocument } from './state/theme-manager';
import { useLibraryStore } from './state/use-library-store';
import type { HeroOriginRect } from './state/viewer-gesture-machine';
import type { FsAdapter } from './storage/platform-fs';
import type { PhotoItem } from './types/library';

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
  const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
  const [viewerOriginRect, setViewerOriginRect] = useState<HeroOriginRect | null>(null);
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
  const [slideshowOpen, setSlideshowOpen] = useState(false);
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [devicePickerOpen, setDevicePickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [watermarkTarget, setWatermarkTarget] = useState<{ open: boolean; photo?: PhotoItem }>({
    open: false,
  });
  const [mapFocusPhoto, setMapFocusPhoto] = useState<PhotoItem | null>(null);
  const [mapPickingPhoto, setMapPickingPhoto] = useState<PhotoItem | null>(null);
  const [effectiveTheme, setEffectiveTheme] = useState<'dark' | 'light'>('dark');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    installGlobalBackListener();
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
    if (activeTab !== 'map') {
      setMapPickingPhoto(null);
    }
  }, [activeTab]);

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

  const triggerSystemFilePicker = () => {
    fileInputRef.current?.click();
  };

  const triggerSmartImport = () => {
    if (luminaMediaBridge.isNativeAvailable()) {
      setDevicePickerOpen(true);
    } else {
      triggerSystemFilePicker();
    }
  };

  const triggerCameraCapture = async () => {
    try {
      const handledNatively = await store.captureFromNativeCamera();
      if (!handledNatively) {
        cameraInputRef.current?.click();
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : '无法调起系统相机');
    }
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

      {/* Top & Bottom Progressive Edge Blur Masks while Browsing Gallery */}
      {activeViewerIndex < 0 && !slideshowOpen && (
        <>
          <div aria-hidden className="edge-blur-top" />
          <div aria-hidden className="edge-blur-bottom" />
        </>
      )}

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
            void store.importFiles(e.target.files);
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
            void store.importFiles(e.target.files);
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
        <GalleryHeader
          settings={store.snapshot.settings}
          effectiveTheme={effectiveTheme}
          chromeHidden={chromeHidden && activeTab !== 'map'}
          photoCount={store.snapshot.photos.length}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          viewMode={store.viewMode}
          onViewModeChange={store.setViewMode}
          filter={store.filter}
          onFilterChange={store.setFilter}
          facets={store.facets}
          albums={store.snapshot.albums}
          onStartSlideshow={() => setSlideshowOpen(true)}
          onOpenAlbumManager={() => setAlbumModalOpen(true)}
          onToggleTheme={() => {
            const nextMode = effectiveTheme === 'dark' ? 'light' : 'dark';
            void store.updateSettings({ themeMode: nextMode });
          }}
        />

        {store.ready && activeTab === 'map' && (
          <FootprintMapView
            photos={store.snapshot.photos}
            thumbUrls={store.thumbUrls}
            effectiveTheme={effectiveTheme}
            focusPhoto={mapFocusPhoto}
            pickingForPhoto={mapPickingPhoto}
            onStartPickingForPhoto={(p) => setMapPickingPhoto(p)}
            onCancelPicking={() => setMapPickingPhoto(null)}
            onAssignManualLocation={async (photoId, loc) => {
              await store.assignManualLocation(photoId, loc);
              setMapPickingPhoto(null);
              showNotice(
                `已标注拍摄足迹 (${loc.label ? `${loc.label} · ` : ''}${loc.latitude.toFixed(3)}°, ${loc.longitude.toFixed(3)}°)`
              );
            }}
            onSelectPhoto={(p) => openPhotoInViewer(p)}
          />
        )}

        {store.ready && activeTab !== 'map' && (
          <GalleryViews
            activeTab={activeTab}
            allPhotosCount={store.snapshot.photos.length}
            hasSamples={hasSamples}
            photos={store.visiblePhotos}
            albums={store.snapshot.albums}
            allPhotos={store.snapshot.photos}
            thumbUrls={store.thumbUrls}
            viewMode={store.viewMode}
            activeWatermark={store.activeWatermark}
            onSelectPhoto={openPhotoInViewer}
            onTriggerImport={triggerSmartImport}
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
            : watermarkTarget.open
              ? 'watermark'
              : settingsOpen
                ? 'settings'
                : 'gallery'
        }
        chromeHidden={chromeHidden && activeTab !== 'map'}
        hasPhotos={store.snapshot.photos.length > 0}
        onGoGallery={() => {
          setActiveTab('gallery');
          setBlindBoxOpen(false);
          setSettingsOpen(false);
          setWatermarkTarget({ open: false });
          setChromeHidden(false);
        }}
        onOpenBlindBox={() => setBlindBoxOpen(true)}
        onTriggerImport={triggerSmartImport}
        onTriggerCamera={() => void triggerCameraCapture()}
        onOpenWatermarkStudio={() =>
          setWatermarkTarget({
            open: true,
            photo: store.visiblePhotos[0] ?? store.snapshot.photos[0],
          })
        }
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Native Full-Album Lossless Picker (Preserves 100% GPS & OPPO Live Photo MP4 Streams) */}
      <DeviceAlbumPickerModal
        open={devicePickerOpen}
        onClose={() => setDevicePickerOpen(false)}
        onImportEntries={(entries) => store.importNativeEntries(entries)}
        onFallbackSystemPicker={triggerSystemFilePicker}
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
          activeWatermark={store.activeWatermark}
          originRect={viewerOriginRect}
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
          onDeletePhoto={store.removePhoto}
          onOpenWatermarkForPhoto={(photo) => setWatermarkTarget({ open: true, photo })}
          onOpenPhotoOnMap={(photo, pickMode) => {
            setViewerPhotoId(null);
            setMapFocusPhoto(photo);
            setMapPickingPhoto(pickMode ? photo : null);
            setActiveTab('map');
          }}
        />
      )}

      {/* Non-Destructive Watermark Studio */}
      {store.activeWatermark && (
        <WatermarkStudioModal
          open={watermarkTarget.open}
          presets={store.snapshot.watermarkPresets}
          activePreset={store.activeWatermark}
          targetPhoto={watermarkTarget.photo ?? store.visiblePhotos[0] ?? store.snapshot.photos[0]}
          thumbUrls={store.thumbUrls}
          onClose={() => setWatermarkTarget({ open: false })}
          onSavePreset={store.saveWatermark}
          onReadOriginalBytes={store.readOriginalBytes}
          onNotify={showNotice}
        />
      )}

      {/* BlindBox 5-Card Fan Shuffle Stage */}
      <BlindBoxModal
        open={blindBoxOpen}
        photos={store.snapshot.photos}
        thumbUrls={store.thumbUrls}
        onClose={() => setBlindBoxOpen(false)}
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

      {/* Settings, Permissions, Theme/Haptics & Lossless ZIP Backup / Restore */}
      <SettingsBackupModal
        open={settingsOpen}
        fs={store.fs}
        snapshot={store.snapshot}
        totalRawBytes={store.totalRawBytes}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={store.updateSettings}
        onRestoreFile={store.restoreFromBackupFile}
        onNotify={showNotice}
      />
    </>
  );
}
