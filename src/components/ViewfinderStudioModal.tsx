import {
  Camera,
  Check,
  ChevronLeft,
  Crop,
  Download,
  Images,
  Layers,
  RotateCcw,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAMERA_DEVICES,
  getCameraDeviceById,
  matchCameraDeviceByExif,
  pickRandomCameraDevice,
} from '../data/camera-devices';
import { triggerLightHaptic } from '../media/haptics';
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
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedPhotoImgRef = useRef<HTMLImageElement | null>(null);
  const loadedDeviceImgRef = useRef<HTMLImageElement | null>(null);
  const blurCacheRef = useRef<{ src: string; canvas: HTMLCanvasElement | null }>({
    src: '',
    canvas: null,
  });
  const rafDrawRef = useRef<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    basePanX: number;
    basePanY: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  useScrollLock(open);
  useBackHandler(open && photoPickerOpen, () => setPhotoPickerOpen(false));
  useBackHandler(open && !photoPickerOpen, () => {
    if (!exporting) onClose();
  });

  // Resolve current active photo safely even if photos list mutates
  const currentPhoto = useMemo(() => {
    if (photos.length === 0) return null;
    if (selectedPhotoId) {
      const found = photos.find((p) => p.id === selectedPhotoId);
      if (found) return found;
    }
    if (initialPhotoId) {
      const found = photos.find((p) => p.id === initialPhotoId);
      if (found) return found;
    }
    return photos[0];
  }, [photos, selectedPhotoId, initialPhotoId]);

  const currentDevice = useMemo(() => getCameraDeviceById(deviceId), [deviceId]);

  const photoSwatches = useMemo<string[]>(() => {
    if (!currentPhoto) return [];
    const entry = palettes[currentPhoto.id] ?? buildFallbackPaletteEntry(currentPhoto);
    return Array.from(new Set(entry.swatches.map((hex) => hex.toUpperCase()))).slice(0, 5);
  }, [currentPhoto, palettes]);

  // Initialize selected photo when modal opens
  useEffect(() => {
    if (!open) {
      setPhotoPickerOpen(false);
      return;
    }
    if (initialPhotoId && photos.some((p) => p.id === initialPhotoId)) {
      setSelectedPhotoId(initialPhotoId);
    } else if (!selectedPhotoId && photos[0]) {
      setSelectedPhotoId(photos[0].id);
    }
  }, [open, initialPhotoId, photos]);

  // Auto-match camera body from EXIF & reset pan/zoom when switching photos
  useEffect(() => {
    if (!open || !currentPhoto) return;
    const match = matchCameraDeviceByExif(currentPhoto.exif);
    setDeviceId(match.device.id);
    setExifMatched(match.matched);
    setPosterState((prev) => ({
      ...prev,
      zoom: 1,
      panX: 0,
      panY: 0,
    }));
  }, [open, currentPhoto?.id]);

  // Draw lightweight 120Hz preview strictly using local thumbnail + cached WebP shell
  const schedulePreviewDraw = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafDrawRef.current !== null) {
      cancelAnimationFrame(rafDrawRef.current);
    }
    rafDrawRef.current = requestAnimationFrame(() => {
      rafDrawRef.current = null;
      const canvas = canvasRef.current;
      const photoImg = loadedPhotoImgRef.current;
      if (!canvas || !photoImg) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const previewWidth = Math.round(Math.min(540, Math.max(320, (window.innerWidth || 360) * 0.82 * dpr)));
      renderViewfinderPoster({
        canvas,
        canvasW: previewWidth,
        photoImg,
        deviceImg: loadedDeviceImgRef.current,
        device: currentDevice,
        state: posterState,
        cachedBlurCanvas: blurCacheRef.current.canvas,
      });
    });
  }, [currentDevice, posterState]);

  // Load thumbnail for preview & compute tiny 96x96 blur cache once per photo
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
            canvas: buildBlurredTopCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height),
          };
        }
        schedulePreviewDraw();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [open, currentThumbUrl, schedulePreviewDraw]);

  // Load camera backplate WebP (cached in memory across switches)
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

  // Redraw immediately when state updates
  useEffect(() => {
    if (!open) return;
    schedulePreviewDraw();
  }, [open, posterState, currentDevice, schedulePreviewDraw]);

  // Release temporary preview/blur canvases cleanly when closing
  useEffect(() => {
    if (open) return;
    if (rafDrawRef.current !== null) {
      cancelAnimationFrame(rafDrawRef.current);
      rafDrawRef.current = null;
    }
    releaseCanvasMemory(blurCacheRef.current.canvas);
    blurCacheRef.current = { src: '', canvas: null };
    releaseCanvasMemory(canvasRef.current);
  }, [open]);

  if (!open || !currentPhoto) return null;

  const photoTitle =
    sanitizeImportedTitle(currentPhoto.backNote.title, currentPhoto.fileName) ||
    currentPhoto.collectionNumber;

  const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.isPrimary === false) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth || 360 : 360;
    if (isInColorOsEdgeGuard(e.clientX, vw)) return;

    const rect = e.currentTarget.getBoundingClientRect();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic event fallback
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      basePanX: posterState.panX,
      basePanY: posterState.panY,
      rectW: Math.max(120, rect.width),
      rectH: Math.max(120, rect.height),
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const sensitivity = 2.4;
    const nextPanX = clamp(drag.basePanX + (dx / drag.rectW) * sensitivity, -1, 1);
    const nextPanY = clamp(drag.basePanY + (dy / drag.rectH) * sensitivity, -1, 1);
    setPosterState((prev) =>
      prev.panX === nextPanX && prev.panY === nextPanY
        ? prev
        : { ...prev, panX: nextPanX, panY: nextPanY }
    );
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Synthetic event fallback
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
  };

  const handleExportHdJpeg = async () => {
    if (exporting || !currentPhoto) return;
    setExporting(true);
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
        state: posterState,
        exportWidth: 1440,
        quality: 0.92,
      });

      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const fileName = `LuminaFolio_${currentDevice.id}_${stamp}.jpg`;
      await luminaMediaBridge.savePosterToGallery(fileName, blob);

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

  return (
    <div className="vf-root" role="dialog" aria-modal="true" aria-label="取景印相工作台">
      {/* ==================== TOP BAR ==================== */}
      <header className="vf-topbar">
        <button
          type="button"
          className="lg-pill lg-surface"
          disabled={exporting}
          onClick={() => {
            void triggerLightHaptic();
            onClose();
          }}
        >
          <ChevronLeft size={15} /> 返回
        </button>

        <button
          type="button"
          className="vf-photo-switch lg-pill lg-surface"
          onClick={() => {
            void triggerLightHaptic();
            setPhotoPickerOpen(true);
          }}
        >
          <Images size={13} />
          <span className="vf-photo-switch-label">{photoTitle}</span>
        </button>

        <button
          type="button"
          className="btn-primary vf-export-btn"
          disabled={exporting}
          onClick={() => void handleExportHdJpeg()}
        >
          {exporting ? (
            <>
              <span className="busy-ring" />
              <span>导出中</span>
            </>
          ) : (
            <>
              <Download size={14} />
              <span>导出高清 JPEG</span>
            </>
          )}
        </button>
      </header>

      {/* ==================== LIVE WYSIWYG PREVIEW STAGE ==================== */}
      <section className="vf-stage">
        <div className="vf-canvas-shell">
          <canvas
            ref={canvasRef}
            className="vf-preview-canvas"
            aria-label="取景印相实时预览画布"
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
          />
        </div>
        <div className="vf-stage-caption">
          <span>{currentDevice.name}</span>
          {exifMatched && <span className="vf-exif-badge">EXIF 自动匹配</span>}
          <span className="vf-drag-tip">拖动画面可微调裁切</span>
        </div>
      </section>

      {/* ==================== COMPACT ONE-HANDED CONTROL DECK ==================== */}
      <section className="vf-panel lg-sheet">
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
                <span className="vf-label">画幅比例</span>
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
                  max={200}
                  step={1}
                  value={Math.round(posterState.zoom * 100)}
                  onChange={(e) => {
                    const nextZoom = clamp(Number(e.target.value) / 100, 1, 2);
                    setPosterState((prev) => ({ ...prev, zoom: nextZoom }));
                  }}
                />
                <button
                  type="button"
                  className="lg-pill vf-reset-btn"
                  disabled={!isCropModified}
                  onClick={handleResetCrop}
                >
                  <RotateCcw size={12} /> 居中
                </button>
              </div>
            </div>
          )}

          {activeTab === 'device' && (
            <div className="vf-device-controls">
              <div className="vf-device-head">
                <span className="vf-label">
                  机背器材 · {currentDevice.category}
                  {exifMatched ? '（已按 EXIF 命中）' : ''}
                </span>
                <button
                  type="button"
                  className="lg-pill lg-pill-gold"
                  style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                  onClick={handleRandomDevice}
                >
                  <Shuffle size={12} /> 随机一台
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
                <span className="vf-label">上半部背景</span>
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

      {/* ==================== LIQUID GLASS PHOTO PICKER SHEET ==================== */}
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
            <div className="vf-picker-grid">
              {photos.map((item) => {
                const selected = item.id === currentPhoto.id;
                const url = thumbUrls[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`vf-picker-tile ${selected ? 'active' : ''}`}
                    onClick={() => {
                      void triggerLightHaptic();
                      setSelectedPhotoId(item.id);
                      setPhotoPickerOpen(false);
                    }}
                  >
                    {url ? <img src={url} alt={item.collectionNumber} loading="lazy" /> : null}
                    {selected && (
                      <span className="vf-picker-check">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
