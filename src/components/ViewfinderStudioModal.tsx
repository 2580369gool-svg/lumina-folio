import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  Images,
  Layers,
  Maximize2,
  RotateCcw,
  RotateCw,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAMERA_DEVICES,
  getCameraDeviceById,
  matchCameraDeviceByExif,
  pickRandomCameraDevice,
} from '../data/camera-devices';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import {
  buildFallbackPaletteEntry,
  type PhotoPaletteEntry,
} from '../media/palette-extractor';
import {
  ASPECT_RATIO_OPTIONS,
  buildBlurredTopCanvas,
  clamp,
  DEFAULT_POSTER_STATE,
  exportViewfinderPosterJpeg,
  isNativeVerticalDevice,
  isPortraitPhoto,
  loadHtmlImage,
  PAPER_COLOR_PRESETS,
  releaseCanvasMemory,
  renderViewfinderPoster,
  type PosterAspectRatio,
  type ViewfinderPosterState,
} from '../media/viewfinder-poster';
import { luminaMediaBridge } from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import { isInColorOsEdgeGuard } from '../state/viewer-gesture-machine';
import { getPhotoStorageMode, sanitizeImportedTitle } from '../storage/library-repo';
import type { PhotoItem } from '../types/library';

type StudioTab = 'compose' | 'device' | 'backdrop';

interface ViewfinderStudioModalProps {
  open: boolean;
  photos: PhotoItem[];
  initialPhotoId?: string | null;
  thumbUrls: Record<string, string>;
  palettes: Record<string, PhotoPaletteEntry>;
  onLoadOriginalUrl: (photo: PhotoItem) => Promise<string>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ViewfinderStudioModal({
  open,
  photos,
  initialPhotoId,
  thumbUrls,
  palettes,
  onLoadOriginalUrl,
  onClose,
  onNotify,
}: ViewfinderStudioModalProps) {
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string>(CAMERA_DEVICES[0].id);
  const [exifMatched, setExifMatched] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('compose');
  const [posterState, setPosterState] = useState<ViewfinderPosterState>(DEFAULT_POSTER_STATE);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  const [pickerPreviewId, setPickerPreviewId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportSaved, setExportSaved] = useState(false);
  const exportSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedPhotoImgRef = useRef<HTMLImageElement | null>(null);
  const loadedDeviceImgRef = useRef<HTMLImageElement | null>(null);
  const blurCacheRef = useRef<{ src: string; canvas: HTMLCanvasElement | null }>({
    src: '',
    canvas: null,
  });
  const rafDrawRef = useRef<number | null>(null);
  const posterStateRef = useRef(posterState);

  // Multi-touch pointer tracker supporting 1-finger tap (toggle chrome), 1-finger pan, and 2-finger pinch zoom
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  if (pointersRef.current.size === 0) {
    posterStateRef.current = posterState;
  }
  const gestureRef = useRef<{
    mode: 'idle' | 'single' | 'pinch';
    startX: number;
    startY: number;
    basePanX: number;
    basePanY: number;
    rectW: number;
    rectH: number;
    moved: boolean;
    hadPinch: boolean;
    pinchStartDist: number;
    pinchStartZoom: number;
  }>({
    mode: 'idle',
    startX: 0,
    startY: 0,
    basePanX: 0,
    basePanY: 0,
    rectW: 320,
    rectH: 480,
    moved: false,
    hadPinch: false,
    pinchStartDist: 1,
    pinchStartZoom: 1,
  });

  useScrollLock(open);
  useBackHandler(open && Boolean(pickerPreviewId), () => setPickerPreviewId(null));
  useBackHandler(open && !pickerPreviewId && photoPickerOpen, () => setPhotoPickerOpen(false));
  useBackHandler(open && !pickerPreviewId && !photoPickerOpen && chromeHidden, () =>
    setChromeHidden(false)
  );
  useBackHandler(open && !pickerPreviewId && !photoPickerOpen && !chromeHidden, () => {
    if (!exporting) onClose();
  });

  const currentPhotoIndex = useMemo(() => {
    if (photos.length === 0) return -1;
    if (selectedPhotoId) {
      const idx = photos.findIndex((p) => p.id === selectedPhotoId);
      if (idx >= 0) return idx;
    }
    if (initialPhotoId) {
      const idx = photos.findIndex((p) => p.id === initialPhotoId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [photos, selectedPhotoId, initialPhotoId]);

  const currentPhoto = currentPhotoIndex >= 0 ? photos[currentPhotoIndex] : null;
  const currentDevice = useMemo(() => getCameraDeviceById(deviceId), [deviceId]);
  const currentDeviceRef = useRef(currentDevice);
  currentDeviceRef.current = currentDevice;
  const nativeVerticalDevice = useMemo(
    () => isNativeVerticalDevice(currentDevice),
    [currentDevice]
  );

  const photoSwatches = useMemo<string[]>(() => {
    if (!currentPhoto) return [];
    const entry = palettes[currentPhoto.id] ?? buildFallbackPaletteEntry(currentPhoto);
    return Array.from(new Set(entry.swatches.map((hex) => hex.toUpperCase()))).slice(0, 5);
  }, [currentPhoto, palettes]);

  // Initialize selected photo & UI state when modal opens
  useEffect(() => {
    if (!open) {
      setPhotoPickerOpen(false);
      setPickerPreviewId(null);
      setChromeHidden(false);
      return;
    }
    setChromeHidden(false);
    if (initialPhotoId && photos.some((p) => p.id === initialPhotoId)) {
      setSelectedPhotoId(initialPhotoId);
    } else if (!selectedPhotoId && photos[0]) {
      setSelectedPhotoId(photos[0].id);
    }
  }, [open, initialPhotoId, photos]);

  // Auto-match camera body from EXIF & auto-orient camera grip to match portrait vs landscape photos
  useEffect(() => {
    if (!open || !currentPhoto) return;
    const match = matchCameraDeviceByExif(currentPhoto.exif);
    setDeviceId(match.device.id);
    setExifMatched(match.matched);

    const portrait = isPortraitPhoto(currentPhoto.width, currentPhoto.height);
    const targetOrientation =
      !isNativeVerticalDevice(match.device) && portrait ? 'portrait' : 'landscape';

    setPosterState((prev) => ({
      ...prev,
      zoom: 1,
      panX: 0,
      panY: 0,
      deviceOrientation: targetOrientation,
    }));
  }, [open, currentPhoto?.id]);

  // Draw lightweight 120Hz preview strictly using local thumbnail + cached WebP shell.
  // Reads refs directly so continuous pan/pinch gestures redraw on rAF with zero React re-renders.
  const schedulePreviewDraw = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafDrawRef.current !== null) return;
    rafDrawRef.current = requestAnimationFrame(() => {
      rafDrawRef.current = null;
      const canvas = canvasRef.current;
      const photoImg = loadedPhotoImgRef.current;
      if (!canvas || !photoImg) return;

      const srcW = photoImg.naturalWidth || photoImg.width || 1200;
      const srcH = photoImg.naturalHeight || photoImg.height || 900;
      const sideBySide = isPortraitPhoto(srcW, srcH);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxPreviewW = sideBySide ? 720 : 600;
      const previewWidth = Math.round(
        Math.min(maxPreviewW, Math.max(360, (window.innerWidth || 360) * 0.94 * dpr))
      );
      renderViewfinderPoster({
        canvas,
        canvasW: previewWidth,
        photoImg,
        deviceImg: loadedDeviceImgRef.current,
        device: currentDeviceRef.current,
        state: posterStateRef.current,
        cachedBlurCanvas: blurCacheRef.current.canvas,
        highQuality: false,
      });
    });
  }, []);

  const currentThumbUrl = currentPhoto ? thumbUrls[currentPhoto.id] || '' : '';
  useEffect(() => {
    if (!open || !currentThumbUrl) return;
    let cancelled = false;
    void loadHtmlImage(currentThumbUrl, false)
      .then((img) => {
        if (cancelled) return;
        loadedPhotoImgRef.current = img;
        if (blurCacheRef.current.src !== currentThumbUrl) {
          releaseCanvasMemory(blurCacheRef.current.canvas);
          blurCacheRef.current = {
            src: currentThumbUrl,
            canvas: buildBlurredTopCanvas(
              img,
              img.naturalWidth || img.width,
              img.naturalHeight || img.height
            ),
          };
        }
        schedulePreviewDraw();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [open, currentThumbUrl, schedulePreviewDraw]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadHtmlImage(currentDevice.imageSrc, true)
      .then((img) => {
        if (cancelled) return;
        loadedDeviceImgRef.current = img;
        schedulePreviewDraw();
      })
      .catch(() => {
        if (!cancelled) {
          loadedDeviceImgRef.current = null;
          schedulePreviewDraw();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, currentDevice.imageSrc, schedulePreviewDraw]);

  useEffect(() => {
    if (!open) return;
    schedulePreviewDraw();
  }, [open, posterState, currentDevice, schedulePreviewDraw]);

  useEffect(() => {
    return () => {
      if (exportSavedTimerRef.current) clearTimeout(exportSavedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setExportSaved(false);
    if (exportSavedTimerRef.current) {
      clearTimeout(exportSavedTimerRef.current);
      exportSavedTimerRef.current = null;
    }
  }, [selectedPhotoId, open]);

  useEffect(() => {
    if (open) return;
    if (rafDrawRef.current !== null) {
      cancelAnimationFrame(rafDrawRef.current);
      rafDrawRef.current = null;
    }
    pointersRef.current.clear();
    releaseCanvasMemory(blurCacheRef.current.canvas);
    blurCacheRef.current = { src: '', canvas: null };
    releaseCanvasMemory(canvasRef.current);
  }, [open]);

  if (!open || !currentPhoto) return null;

  const photoTitle =
    sanitizeImportedTitle(currentPhoto.backNote.title, currentPhoto.fileName) ||
    currentPhoto.collectionNumber;

  const stepPhoto = (delta: number) => {
    if (photos.length <= 1) return;
    void triggerLightHaptic();
    const nextIdx = (currentPhotoIndex + delta + photos.length) % photos.length;
    setSelectedPhotoId(photos[nextIdx].id);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth || 360 : 360;
    if (pointersRef.current.size === 0 && isInColorOsEdgeGuard(e.clientX, vw)) return;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic event fallback
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = e.currentTarget.getBoundingClientRect();

    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        mode: 'single',
        startX: e.clientX,
        startY: e.clientY,
        basePanX: posterStateRef.current.panX,
        basePanY: posterStateRef.current.panY,
        rectW: Math.max(120, rect.width),
        rectH: Math.max(120, rect.height),
        moved: false,
        hadPinch: false,
        pinchStartDist: 1,
        pinchStartZoom: posterStateRef.current.zoom,
      };
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      gestureRef.current.mode = 'pinch';
      gestureRef.current.moved = true;
      gestureRef.current.hadPinch = true;
      gestureRef.current.pinchStartDist = dist;
      gestureRef.current.pinchStartZoom = posterStateRef.current.zoom;
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;

    if (pointersRef.current.size >= 2 && g.mode === 'pinch') {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const ratio = dist / Math.max(12, g.pinchStartDist);
      const nextZoom = clamp(Number((g.pinchStartZoom * ratio).toFixed(3)), 1, 3);
      if (posterStateRef.current.zoom !== nextZoom) {
        posterStateRef.current = { ...posterStateRef.current, zoom: nextZoom };
        schedulePreviewDraw();
      }
      return;
    }

    if (pointersRef.current.size === 1 && g.mode === 'single') {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (!g.moved && Math.hypot(dx, dy) < 6) {
        return;
      }
      g.moved = true;
      const sensitivity = 2.4;
      const nextPanX = clamp(g.basePanX + (dx / g.rectW) * sensitivity, -1, 1);
      const nextPanY = clamp(g.basePanY + (dy / g.rectH) * sensitivity, -1, 1);
      if (posterStateRef.current.panX !== nextPanX || posterStateRef.current.panY !== nextPanY) {
        posterStateRef.current = { ...posterStateRef.current, panX: nextPanX, panY: nextPanY };
        schedulePreviewDraw();
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const hadPointer = pointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Synthetic event fallback
    }
    if (!hadPointer) return;

    const g = gestureRef.current;
    if (pointersRef.current.size === 0) {
      const isCleanTap = g.mode === 'single' && !g.moved && !g.hadPinch;
      const hadTransform = g.moved || g.hadPinch;
      gestureRef.current.mode = 'idle';
      if (isCleanTap) {
        void triggerLightHaptic();
        setChromeHidden((v) => !v);
      } else if (hadTransform) {
        // Commit final ref-driven gesture transform to React state once (zero mid-gesture re-renders)
        const committed = posterStateRef.current;
        setPosterState((prev) =>
          prev.zoom === committed.zoom &&
          prev.panX === committed.panX &&
          prev.panY === committed.panY
            ? prev
            : committed
        );
      }
    } else if (pointersRef.current.size === 1) {
      // Transition smoothly from pinch back to 1-finger pan without jumping
      const [remaining] = Array.from(pointersRef.current.values());
      g.mode = 'single';
      g.startX = remaining.x;
      g.startY = remaining.y;
      g.basePanX = posterStateRef.current.panX;
      g.basePanY = posterStateRef.current.panY;
      g.moved = true;
    }
  };

  const handleStageBackdropClick = (e: React.MouseEvent<HTMLElement>) => {
    // Clicking the empty area around the canvas also toggles immersive UI visibility
    if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('vf-canvas-shell')) {
      void triggerLightHaptic();
      setChromeHidden((v) => !v);
    }
  };

  const handleResetCrop = () => {
    void triggerLightHaptic();
    setPosterState((prev) => ({ ...prev, zoom: 1, panX: 0, panY: 0 }));
  };

  const handleRandomDevice = () => {
    void triggerLightHaptic();
    const next = pickRandomCameraDevice(currentDevice.id);
    setDeviceId(next.id);
    setExifMatched(false);
    if (isNativeVerticalDevice(next)) {
      setPosterState((prev) => ({ ...prev, deviceOrientation: 'landscape' }));
    }
  };

  const handleExportHdJpeg = async () => {
    if (exporting || !currentPhoto) return;
    setExporting(true);
    setExportSaved(false);
    if (exportSavedTimerRef.current) {
      clearTimeout(exportSavedTimerRef.current);
      exportSavedTimerRef.current = null;
    }
    void triggerLightHaptic();

    let resolvedOriginalUrl = '';
    const isUriRef = getPhotoStorageMode(currentPhoto) === 'uri_ref';
    try {
      let sourceUrl = '';
      try {
        resolvedOriginalUrl = await onLoadOriginalUrl(currentPhoto);
        sourceUrl = resolvedOriginalUrl;
      } catch {
        sourceUrl = '';
      }

      let usedThumbFallback = false;
      if (!sourceUrl) {
        if (!currentThumbUrl) {
          onNotify('原图不可用，请重新关联系统相册原图后再试');
          return;
        }
        sourceUrl = currentThumbUrl;
        usedThumbFallback = true;
      }

      const { blob } = await exportViewfinderPosterJpeg({
        photoSrc: sourceUrl,
        device: currentDevice,
        state: posterStateRef.current,
        quality: 0.92,
      });

      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const fileName = `LuminaFolio_${currentDevice.id}_${stamp}.jpg`;
      await luminaMediaBridge.savePosterToGallery(fileName, blob);

      setExportSaved(true);
      void triggerFlipSnapHaptic();
      exportSavedTimerRef.current = setTimeout(() => {
        setExportSaved(false);
        exportSavedTimerRef.current = null;
      }, 2200);

      onNotify(
        usedThumbFallback
          ? '系统原图已失效，已基于馆藏缩略图导出至相册 Pictures/LuminaFolio'
          : '高清取景印相已保存至相册 Pictures/LuminaFolio'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导出失败，请重试';
      onNotify(`导出失败：${msg}`);
    } finally {
      if (resolvedOriginalUrl && resolvedOriginalUrl.startsWith('blob:')) {
        URL.revokeObjectURL(resolvedOriginalUrl);
      }
      if (isUriRef) {
        void luminaMediaBridge.cleanupTempViewerCache();
      }
      setExporting(false);
    }
  };

  const isCropModified =
    posterState.zoom > 1.005 ||
    Math.abs(posterState.panX) > 0.01 ||
    Math.abs(posterState.panY) > 0.01;

  const pickerPreviewIndex = pickerPreviewId
    ? photos.findIndex((p) => p.id === pickerPreviewId)
    : -1;
  const pickerPreviewPhoto = pickerPreviewIndex >= 0 ? photos[pickerPreviewIndex] : null;

  return (
    <div
      className={`vf-root ${chromeHidden ? 'is-immersive' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="取景印相工作台"
    >
      {/* ==================== LIVE WYSIWYG PREVIEW STAGE (EXPANDS FULLSCREEN WHEN CHROME HIDDEN) ==================== */}
      <section className="vf-stage" onClick={handleStageBackdropClick}>
        <div className="vf-canvas-shell">
          <canvas
            ref={canvasRef}
            className="vf-preview-canvas"
            aria-label="取景印相实时预览画布"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
          />
        </div>
        <div className={`vf-stage-caption ${chromeHidden ? 'is-hidden' : ''}`}>
          <span>{currentDevice.name}</span>
          {!nativeVerticalDevice && posterState.deviceOrientation === 'portrait' && (
            <span className="vf-exif-badge">竖握 90°</span>
          )}
          {exifMatched && <span className="vf-exif-badge">EXIF 匹配</span>}
          <span className="vf-drag-tip">轻点全屏 · 拖拽/双指调构图</span>
        </div>
      </section>

      {/* ==================== TOP BAR (AUTO-HIDES IN IMMERSIVE MODE) ==================== */}
      <header className={`vf-topbar ${chromeHidden ? 'is-hidden' : ''}`}>
        <button
          type="button"
          className="lg-pill lg-surface vf-back-btn"
          disabled={exporting}
          onClick={() => {
            void triggerLightHaptic();
            onClose();
          }}
        >
          <ChevronLeft size={15} /> 返回
        </button>

        <div className="vf-photo-nav lg-surface">
          {photos.length > 1 && (
            <button
              type="button"
              className="vf-step-btn"
              aria-label="上一张作品"
              onClick={() => stepPhoto(-1)}
            >
              <ChevronLeft size={14} />
            </button>
          )}
          <button
            type="button"
            className="vf-photo-switch"
            aria-label="打开馆藏作品列表"
            onClick={() => {
              void triggerLightHaptic();
              setPhotoPickerOpen(true);
            }}
          >
            <Images size={13} />
            <span className="vf-photo-switch-label">{photoTitle}</span>
          </button>
          {photos.length > 1 && (
            <button
              type="button"
              className="vf-step-btn"
              aria-label="下一张作品"
              onClick={() => stepPhoto(1)}
            >
              <ChevronRight size={14} />
            </button>
          )}
        </div>

        <m.button
          type="button"
          className={`btn-primary vf-export-btn ${exportSaved ? 'is-saved' : ''}`}
          disabled={exporting}
          animate={exportSaved ? { scale: [1, 1.07, 0.98, 1] } : { scale: 1 }}
          whileTap={exporting ? undefined : { scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 460, damping: 28 }}
          onClick={() => void handleExportHdJpeg()}
        >
          <AnimatePresence mode="wait" initial={false}>
            {exporting ? (
              <m.span
                key="exporting"
                className="vf-export-state"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.14 }}
              >
                <span className="busy-ring" />
                <span>导出中</span>
              </m.span>
            ) : exportSaved ? (
              <m.span
                key="saved"
                className="vf-export-state"
                initial={{ opacity: 0, scale: 0.4, rotate: -32 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.75 }}
                transition={{ type: 'spring', stiffness: 520, damping: 22, mass: 0.8 }}
              >
                <Check size={15} strokeWidth={3} />
                <span>已保存</span>
              </m.span>
            ) : (
              <m.span
                key="idle"
                className="vf-export-state"
                initial={{ opacity: 0, scale: 0.82 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.82 }}
                transition={{ duration: 0.15 }}
              >
                <Download size={14} />
                <span>导出</span>
              </m.span>
            )}
          </AnimatePresence>
        </m.button>
      </header>

      {/* ==================== COMPACT ONE-HANDED CONTROL DECK ==================== */}
      <section className={`vf-panel lg-sheet ${chromeHidden ? 'is-hidden' : ''}`}>
        <div className="vf-tabs" role="tablist" aria-label="取景印相调节分组">
          {(
            [
              ['compose', '构图', Crop],
              ['device', '机身', Camera],
              ['backdrop', '背景', Layers],
            ] as Array<[StudioTab, string, typeof Crop]>
          ).map(([tabKey, label, Icon]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={activeTab === tabKey}
              className={`vf-tab-btn ${activeTab === tabKey ? 'active' : ''}`}
              onClick={() => {
                void triggerLightHaptic();
                setActiveTab(tabKey);
              }}
            >
              <Icon size={13} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="vf-panel-body">
          {activeTab === 'compose' && (
            <div className="vf-compose-controls">
              <div className="vf-control-row">
                <span className="vf-label">画幅</span>
                <div className="vf-pill-group">
                  {ASPECT_RATIO_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`lg-pill ${posterState.aspectRatio === opt.key ? 'active' : ''}`}
                      onClick={() => {
                        void triggerLightHaptic();
                        setPosterState((prev) => ({
                          ...prev,
                          aspectRatio: opt.key as PosterAspectRatio,
                        }));
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vf-control-row">
                <span className="vf-label">缩放 {Math.round(posterState.zoom * 100)}%</span>
                <input
                  type="range"
                  className="vf-slider"
                  aria-label="缩放比例"
                  min={100}
                  max={300}
                  step={1}
                  value={Math.round(posterState.zoom * 100)}
                  onChange={(e) => {
                    const nextZoom = clamp(Number(e.target.value) / 100, 1, 3);
                    setPosterState((prev) => ({ ...prev, zoom: nextZoom }));
                  }}
                />
                <button
                  type="button"
                  className="lg-pill vf-reset-btn"
                  disabled={!isCropModified}
                  onClick={handleResetCrop}
                >
                  <RotateCcw size={11} /> 居中
                </button>
              </div>
            </div>
          )}

          {activeTab === 'device' && (
            <div className="vf-device-controls">
              <div className="vf-device-head">
                <div className="vf-device-head-actions">
                  {!nativeVerticalDevice && (
                    <button
                      type="button"
                      className={`lg-pill ${posterState.deviceOrientation === 'portrait' ? 'active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: '0.7rem' }}
                      onClick={() => {
                        void triggerLightHaptic();
                        setPosterState((prev) => ({
                          ...prev,
                          deviceOrientation:
                            prev.deviceOrientation === 'portrait' ? 'landscape' : 'portrait',
                        }));
                      }}
                    >
                      <RotateCw size={11} />
                      {posterState.deviceOrientation === 'portrait' ? '竖握 90°' : '横握'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`lg-pill ${posterState.screenFit === 'contain' ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.7rem' }}
                    onClick={() => {
                      void triggerLightHaptic();
                      setPosterState((prev) => ({
                        ...prev,
                        screenFit: prev.screenFit === 'contain' ? 'cover' : 'contain',
                      }));
                    }}
                  >
                    {posterState.screenFit === 'contain' ? '屏内完整' : '屏内铺满'}
                  </button>
                </div>

                <button
                  type="button"
                  className="lg-pill lg-pill-gold"
                  style={{ padding: '4px 9px', fontSize: '0.7rem' }}
                  onClick={handleRandomDevice}
                >
                  <Shuffle size={11} /> 随机一台
                </button>
              </div>

              <div className="vf-device-strip" role="listbox" aria-label="更换机身">
                {CAMERA_DEVICES.map((dev) => {
                  const selected = dev.id === currentDevice.id;
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`vf-device-card ${selected ? 'active' : ''}`}
                      onClick={() => {
                        void triggerLightHaptic();
                        setDeviceId(dev.id);
                        setExifMatched(false);
                        if (isNativeVerticalDevice(dev)) {
                          setPosterState((prev) => ({ ...prev, deviceOrientation: 'landscape' }));
                        }
                      }}
                    >
                      <div className="vf-device-thumb-box">
                        <img src={dev.imageSrc} alt={dev.name} draggable={false} />
                      </div>
                      <span className="vf-device-name">{dev.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'backdrop' && (
            <div className="vf-backdrop-controls">
              <div className="vf-control-row">
                <span className="vf-label">背景模式</span>
                <div className="vf-pill-group">
                  <button
                    type="button"
                    className={`lg-pill ${posterState.backgroundMode === 'blur' ? 'active' : ''}`}
                    onClick={() => {
                      void triggerLightHaptic();
                      setPosterState((prev) => ({ ...prev, backgroundMode: 'blur' }));
                    }}
                  >
                    <Sparkles size={12} /> 虚化氛围
                  </button>
                  <button
                    type="button"
                    className={`lg-pill ${posterState.backgroundMode === 'solid' ? 'active' : ''}`}
                    onClick={() => {
                      void triggerLightHaptic();
                      setPosterState((prev) => ({ ...prev, backgroundMode: 'solid' }));
                    }}
                  >
                    纯色艺术纸
                  </button>
                </div>
              </div>

              {posterState.backgroundMode === 'solid' ? (
                <div className="vf-swatch-groups">
                  <div className="vf-swatch-row">
                    <span className="vf-mini-label">艺术纸色</span>
                    <div className="vf-swatches">
                      {PAPER_COLOR_PRESETS.map((preset) => {
                        const active =
                          posterState.solidColor.toUpperCase() === preset.hex.toUpperCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            title={preset.label}
                            aria-label={`纸色 ${preset.label}`}
                            className={`vf-swatch-dot ${active ? 'active' : ''}`}
                            style={{ backgroundColor: preset.hex }}
                            onClick={() => {
                              void triggerLightHaptic();
                              setPosterState((prev) => ({
                                ...prev,
                                backgroundMode: 'solid',
                                solidColor: preset.hex,
                              }));
                            }}
                          >
                            {active && <Check size={11} color="#0f172a" strokeWidth={3} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {photoSwatches.length > 0 && (
                    <div className="vf-swatch-row">
                      <span className="vf-mini-label">照片主色</span>
                      <div className="vf-swatches">
                        {photoSwatches.map((hex, idx) => {
                          const active = posterState.solidColor.toUpperCase() === hex.toUpperCase();
                          return (
                            <button
                              key={`${hex}-${idx}`}
                              type="button"
                              title={`照片主色 ${hex}`}
                              aria-label={`照片主色 ${hex}`}
                              className={`vf-swatch-dot ${active ? 'active' : ''}`}
                              style={{ backgroundColor: hex }}
                              onClick={() => {
                                void triggerLightHaptic();
                                setPosterState((prev) => ({
                                  ...prev,
                                  backgroundMode: 'solid',
                                  solidColor: hex,
                                }));
                              }}
                            >
                              {active && <Check size={11} color="#ffffff" strokeWidth={3} />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="vf-blur-note">
                  基于当前照片 96×96 离屏柔焦渲染，自动叠加暗房边缘暗角，零显存负担。
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ==================== FIXED 3-COLUMN LARGE PHOTO PICKER SHEET ==================== */}
      {photoPickerOpen && (
        <div className="sheet-overlay" onClick={() => setPhotoPickerOpen(false)}>
          <div className="sheet-panel lg-sheet vf-picker-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-title">
              <span>切换馆藏作品（{photos.length} 幅）</span>
              <button
                type="button"
                aria-label="关闭选图面板"
                className="lg-pill icon-btn"
                onClick={() => setPhotoPickerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="vf-picker-scroll">
              <div className="vf-picker-grid">
                {photos.map((item) => {
                  const selected = item.id === currentPhoto.id;
                  const url = thumbUrls[item.id];
                  return (
                    <div
                      key={item.id}
                      className={`vf-picker-tile ${selected ? 'active' : ''}`}
                    >
                      <button
                        type="button"
                        className="vf-picker-tile-btn"
                        aria-label={`选择作品 ${item.collectionNumber}`}
                        onClick={() => {
                          void triggerLightHaptic();
                          setSelectedPhotoId(item.id);
                          setPhotoPickerOpen(false);
                        }}
                      >
                        {url ? <img src={url} alt={item.collectionNumber} loading="lazy" /> : null}
                      </button>

                      <button
                        type="button"
                        className="vf-picker-zoom-btn"
                        aria-label={`查看大图 ${item.collectionNumber}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void triggerLightHaptic();
                          setPickerPreviewId(item.id);
                        }}
                      >
                        <Maximize2 size={12} />
                      </button>

                      <span className="vf-picker-num">{item.collectionNumber}</span>

                      {selected && (
                        <span className="vf-picker-check">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== LARGE PHOTO PREVIEW LIGHTBOX INSIDE PICKER ==================== */}
      {pickerPreviewPhoto && (
        <div
          className="vf-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="选图大图预览"
          onClick={() => setPickerPreviewId(null)}
        >
          <div className="vf-lightbox-top" onClick={(e) => e.stopPropagation()}>
            <span className="vf-lightbox-title">
              {pickerPreviewPhoto.collectionNumber} · {pickerPreviewPhoto.width}×
              {pickerPreviewPhoto.height}
            </span>
            <button
              type="button"
              aria-label="关闭大图预览"
              className="lg-pill icon-btn"
              onClick={() => setPickerPreviewId(null)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="vf-lightbox-stage" onClick={(e) => e.stopPropagation()}>
            {thumbUrls[pickerPreviewPhoto.id] && (
              <img
                src={thumbUrls[pickerPreviewPhoto.id]}
                alt={pickerPreviewPhoto.collectionNumber}
                className="vf-lightbox-img"
              />
            )}
          </div>

          <div className="vf-lightbox-actions" onClick={(e) => e.stopPropagation()}>
            {photos.length > 1 && (
              <button
                type="button"
                className="lg-pill"
                onClick={() => {
                  const prevIdx = (pickerPreviewIndex - 1 + photos.length) % photos.length;
                  setPickerPreviewId(photos[prevIdx].id);
                }}
              >
                <ChevronLeft size={14} /> 上一张
              </button>
            )}

            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                void triggerLightHaptic();
                setSelectedPhotoId(pickerPreviewPhoto.id);
                setPickerPreviewId(null);
                setPhotoPickerOpen(false);
              }}
            >
              <Check size={14} /> 选用这张
            </button>

            {photos.length > 1 && (
              <button
                type="button"
                className="lg-pill"
                onClick={() => {
                  const nextIdx = (pickerPreviewIndex + 1) % photos.length;
                  setPickerPreviewId(photos[nextIdx].id);
                }}
              >
                下一张 <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
