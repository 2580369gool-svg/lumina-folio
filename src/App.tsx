import { useEffect, useMemo, useRef, useState } from 'react';
import { AlbumManagerModal } from './components/AlbumManagerModal';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { BlindBoxModal } from './components/BlindBoxModal';
import { DarkroomSlideshow } from './components/DarkroomSlideshow';
import { FloatingDock } from './components/FloatingDock';
import { GalleryHeader, type TopTab } from './components/GalleryHeader';
import { GalleryViews } from './components/GalleryViews';
import { ImmersiveViewer } from './components/ImmersiveViewer';
import { ImportRitualOverlay } from './components/ImportRitualOverlay';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { WatermarkStudioModal } from './components/WatermarkStudioModal';
import type { buildPreviewAndPalette } from './media/exif-palette';
import { installGlobalBackListener } from './state/back-stack';
import { useLibraryStore } from './state/use-library-store';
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

  const [activeTab, setActiveTab] = useState<TopTab>('gallery');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
  const [slideshowOpen, setSlideshowOpen] = useState(false);
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [watermarkTarget, setWatermarkTarget] = useState<{ open: boolean; photo?: PhotoItem }>({
    open: false,
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    installGlobalBackListener();
  }, []);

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

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const openPhotoInViewer = (photo: PhotoItem) => {
    const idx = store.visiblePhotos.findIndex((p) => p.id === photo.id);
    if (idx >= 0) {
      setViewerIndex(idx);
    } else {
      store.setFilter({});
      const allIdx = store.snapshot.photos.findIndex((p) => p.id === photo.id);
      if (allIdx >= 0) setViewerIndex(allIdx);
    }
  };

  return (
    <>
      <AmbientBackdrop palette={ambientPalette} />

      {/* Hidden 1:1 Original Photo Byte Input */}
      <input
        ref={fileInputRef}
        data-testid="raw-photo-input"
        type="file"
        accept="image/*,.heic,.heif,.dng"
        multiple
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
            activeWatermark={store.activeWatermark}
            onSelectPhoto={openPhotoInViewer}
            onTriggerImport={triggerFilePicker}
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
        hasPhotos={store.snapshot.photos.length > 0}
        onGoGallery={() => {
          setActiveTab('gallery');
          setBlindBoxOpen(false);
          setSettingsOpen(false);
          setWatermarkTarget({ open: false });
        }}
        onOpenBlindBox={() => setBlindBoxOpen(true)}
        onTriggerImport={triggerFilePicker}
        onOpenWatermarkStudio={() =>
          setWatermarkTarget({
            open: true,
            photo: store.visiblePhotos[0] ?? store.snapshot.photos[0],
          })
        }
        onOpenSettings={() => setSettingsOpen(true)}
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

      {/* Full-Screen Immersive Viewer (Feel A + 3D Dual-Sided Slab + Raw Zoom) */}
      {viewerIndex !== null && store.visiblePhotos[viewerIndex] && (
        <ImmersiveViewer
          photos={store.visiblePhotos}
          currentIndex={viewerIndex}
          thumbUrls={store.thumbUrls}
          albums={store.snapshot.albums}
          activeWatermark={store.activeWatermark}
          onChangeIndex={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onLoadOriginalUrl={store.loadOriginalUrl}
          onUpdateMeta={store.updateMeta}
          onUpdateNote={store.updateNote}
          onDeletePhoto={store.removePhoto}
          onOpenWatermarkForPhoto={(photo) => setWatermarkTarget({ open: true, photo })}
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

      {/* BlindBox 3D Random Draw */}
      <BlindBoxModal
        open={blindBoxOpen}
        photos={store.snapshot.photos}
        thumbUrls={store.thumbUrls}
        onClose={() => setBlindBoxOpen(false)}
        onInspectInViewer={openPhotoInViewer}
      />

      {/* Darkroom Breathing Slideshow */}
      <DarkroomSlideshow
        open={slideshowOpen}
        photos={store.visiblePhotos.length > 0 ? store.visiblePhotos : store.snapshot.photos}
        thumbUrls={store.thumbUrls}
        intervalSec={store.snapshot.settings.slideshowIntervalSec}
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

      {/* Settings & Lossless ZIP Backup / Restore */}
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
