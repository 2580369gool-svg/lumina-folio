import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronLeft,
  Edit3,
  FolderHeart,
  Frame,
  Italic,
  Rotate3d,
  Stamp,
  Star,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import { useBackHandler } from '../state/back-stack';
import {
  createInitialViewerState,
  isInColorOsEdgeGuard,
  isShowingBackFace,
  transitionViewerGesture,
  type ViewerGestureEvent,
} from '../state/viewer-gesture-machine';
import { getPhotoFocalLabel, sanitizeImportedTitle } from '../storage/library-repo';
import type {
  Album,
  BackFontFamily,
  BackInkColor,
  BackSideNote,
  FramingMode,
  PhotoItem,
  WatermarkPreset,
} from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';
import { PhotoCard3D } from './PhotoCard3D';

interface ImmersiveViewerProps {
  photos: PhotoItem[];
  currentIndex: number;
  thumbUrls: Record<string, string>;
  albums: Album[];
  activeWatermark?: WatermarkPreset;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onLoadOriginalUrl: (photo: PhotoItem) => Promise<string>;
  onUpdateMeta: (
    photoId: string,
    patch: Partial<Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds'>>
  ) => Promise<void>;
  onUpdateNote: (photoId: string, patch: Partial<BackSideNote>) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onOpenWatermarkForPhoto: (photo: PhotoItem) => void;
}

export function ImmersiveViewer({
  photos,
  currentIndex,
  thumbUrls,
  albums,
  activeWatermark,
  onChangeIndex,
  onClose,
  onLoadOriginalUrl,
  onUpdateMeta,
  onUpdateNote,
  onDeletePhoto,
  onOpenWatermarkForPhoto,
}: ImmersiveViewerProps) {
  const photo = photos[currentIndex];
  const [gState, setGState] = useState(() => createInitialViewerState());
  const gStateRef = useRef(gState);
  gStateRef.current = gState;
  const [isDragging, setIsDragging] = useState(false);
  const [swipeTrackX, setSwipeTrackX] = useState(0);
  const [enterDir, setEnterDir] = useState<'next' | 'prev' | null>(null);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [editingBack, setEditingBack] = useState(false);
  const [pickingFrames, setPickingFrames] = useState(false);
  const [pickingAlbums, setPickingAlbums] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Backside live editor fields
  const [draftNote, setDraftNote] = useState<BackSideNote | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
    time: number;
  } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchInitDistRef = useRef<number | null>(null);
  const pinchInitScaleRef = useRef(1);

  useBackHandler(editingBack, () => setEditingBack(false));
  useBackHandler(!editingBack && Boolean(photo), () => {
    if (gState.mode === 'ZoomRaw') {
      dispatch({ type: 'DOUBLE_TAP_RESET' });
    } else if (gState.mode === 'Flip3D') {
      dispatch({ type: 'EXIT_3D_MODE' });
    } else {
      onClose();
    }
  });

  // Measure real center-stage box so vertical 2304x4096 photos fit 100% cleanly without overlapping bottom EXIF/controls
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setStageBox({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const next = transitionViewerGesture(gStateRef.current, { type: 'PHOTO_CHANGED' }).state;
    gStateRef.current = next;
    setGState(next);
    setRawUrl(null);
    setSwipeTrackX(0);
    setConfirmDelete(false);
  }, [photo?.id]);

  // Lazy-load 100% lossless original file URL as soon as user zooms > 1.05x
  useEffect(() => {
    let cancelled = false;
    if (photo && gState.mode === 'ZoomRaw' && !rawUrl) {
      void onLoadOriginalUrl(photo).then((u) => {
        if (!cancelled) setRawUrl(u);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [photo, gState.mode, rawUrl, onLoadOriginalUrl]);

  if (!photo) return null;

  const dispatch = (event: ViewerGestureEvent) => {
    const res = transitionViewerGesture(gStateRef.current, event);
    gStateRef.current = res.state;
    setGState(res.state);
    if (res.sideEffect === 'HAPTIC_FLIP_SNAP') {
      void triggerFlipSnapHaptic();
    } else if (res.sideEffect === 'NEXT_PHOTO' && currentIndex < photos.length - 1) {
      void triggerLightHaptic();
      setEnterDir('next');
      onChangeIndex(currentIndex + 1);
    } else if (res.sideEffect === 'PREV_PHOTO' && currentIndex > 0) {
      void triggerLightHaptic();
      setEnterDir('prev');
      onChangeIndex(currentIndex - 1);
    }
  };

  const openBackEditor = () => {
    setDraftNote({
      ...photo.backNote,
      title: sanitizeImportedTitle(photo.backNote.title),
    });
    setEditingBack(true);
  };

  const saveBackEditor = async () => {
    if (!draftNote) return;
    await onUpdateNote(photo.id, draftNote);
    setEditingBack(false);
    if (!isShowingBackFace(gStateRef.current.rotationY)) {
      dispatch({ type: 'QUICK_FLIP_180' });
    }
  };

  const calcTouchDist = () => {
    const pts = Array.from(activeTouchesRef.current.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const vw = window.innerWidth || 360;
    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activeTouchesRef.current.size === 2) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      pinchInitDistRef.current = calcTouchDist();
      pinchInitScaleRef.current = gStateRef.current.zoomScale;
      pointerStartRef.current = null;
      setIsDragging(false);
      setSwipeTrackX(0);
      return;
    }

    if (isInColorOsEdgeGuard(e.clientX, vw)) {
      pointerStartRef.current = null;
      return;
    }

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic pointer events in unit tests may not have an active hardware pointerId
    }

    pointerStartRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      time: Date.now(),
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activeTouchesRef.current.size >= 2 && pinchInitDistRef.current) {
      const dist = calcTouchDist();
      if (dist > 8) {
        const nextScale = pinchInitScaleRef.current * (dist / pinchInitDistRef.current);
        dispatch({ type: 'PINCH_ZOOM', scale: nextScale });
      }
      return;
    }

    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 7) start.moved = true;

    const vw = window.innerWidth || 360;
    if (gStateRef.current.mode === 'Flip3D') {
      dispatch({
        type: 'DRAG_3D_MOVE',
        startX: start.x,
        deltaX: dx,
        deltaY: dy,
        viewportWidth: vw,
      });
    } else if (gStateRef.current.mode === 'ZoomRaw') {
      const scaleDiv = Math.max(1, gStateRef.current.zoomScale);
      dispatch({ type: 'PAN_ZOOM', deltaX: dx / scaleDiv, deltaY: dy / scaleDiv });
      start.x = e.clientX;
      start.y = e.clientY;
    } else if (gStateRef.current.mode === 'Browse1X' && start.moved) {
      setSwipeTrackX(dx * 0.42);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activeTouchesRef.current.delete(e.pointerId);
    if (activeTouchesRef.current.size < 2) {
      pinchInitDistRef.current = null;
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events
    }

    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    setIsDragging(false);
    setSwipeTrackX(0);

    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const vw = window.innerWidth || 360;

    if (!start.moved) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
        dispatch({ type: 'DOUBLE_TAP_RESET' });
      } else {
        singleTapTimerRef.current = setTimeout(() => {
          singleTapTimerRef.current = null;
          dispatch({ type: 'TAP_STAGE' });
        }, 210);
      }
      return;
    }

    if (gStateRef.current.mode === 'Flip3D') {
      dispatch({ type: 'DRAG_3D_END' });
    } else if (gStateRef.current.mode === 'Browse1X') {
      dispatch({
        type: 'SWIPE_END',
        startX: start.x,
        deltaX: dx,
        viewportWidth: vw,
      });
    }
  };

  const displayUrl = (gState.mode === 'ZoomRaw' && rawUrl) || thumbUrls[photo.id] || '';
  const focalLabel = getPhotoFocalLabel(photo);
  const cleanTitle = sanitizeImportedTitle(photo.backNote.title);
  const cameraHeadline =
    cleanTitle ||
    [photo.exif.model, photo.exif.lensModel].filter(Boolean).join(' · ') ||
    photo.collectionNumber;
  const exifSummary =
    [
      focalLabel,
      photo.exif.fNumber ? `f/${photo.exif.fNumber}` : null,
      photo.exif.exposureTime,
      photo.exif.iso ? `ISO ${photo.exif.iso}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'RAW ORIGINAL';

  const viewportW = typeof window !== 'undefined' ? window.innerWidth || 360 : 360;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight || 785 : 785;
  const cardMaxW =
    stageBox.w > 40 ? Math.min(stageBox.w - 24, 480) : Math.min(viewportW - 28, 420);
  const cardMaxH =
    stageBox.h > 40
      ? Math.max(180, stageBox.h - 14)
      : Math.max(220, viewportH - (gState.chromeVisible ? 290 : 70));
  const onBack = isShowingBackFace(gState.rotationY);

  return (
    <div className="viewer-root">
      <AmbientBackdrop palette={photo.palette} intensity={1.08} />

      {/* ==================== NON-OVERLAPPING TOP ZONE ==================== */}
      <div className={`viewer-top-zone ${gState.chromeVisible ? '' : 'is-hidden'}`}>
        <div className="viewer-topbar">
          <button type="button" className="lg-pill lg-surface" onClick={onClose}>
            <ChevronLeft size={15} /> 返回
          </button>

          <div className="viewer-counter lg-surface">
            <strong>{photo.collectionNumber}</strong>
            <span>
              {currentIndex + 1} / {photos.length}
            </span>
          </div>

          <button
            type="button"
            className={`lg-pill lg-surface ${photo.isMasterpiece ? 'lg-pill-gold' : ''}`}
            onClick={() => void onUpdateMeta(photo.id, { isMasterpiece: !photo.isMasterpiece })}
          >
            <Star size={13} fill={photo.isMasterpiece ? '#fde68a' : 'none'} color="#fde68a" />
            <span>{photo.isMasterpiece ? '代表作' : '设为代表作'}</span>
          </button>
        </div>

        {gState.mode === 'Flip3D' && (
          <div className="mode-hint lg-surface">
            <Rotate3d size={13} color="#fde68a" />
            <span>3D 把玩 · 左右拖动相纸翻转{onBack ? '（背面手记）' : ''}</span>
          </div>
        )}
        {gState.mode === 'ZoomRaw' && (
          <div className="mode-hint lg-surface">
            <ZoomIn size={13} color="#7dd3fc" />
            <span>100% 原图 ({gState.zoomScale.toFixed(1)}x) · 双击画面复位</span>
          </div>
        )}
      </div>

      {/* ==================== DEDICATED MEASURED 3D & RAW ZOOM STAGE ==================== */}
      <div
        ref={stageRef}
        className="viewer-center-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => {
          if (onBack) return;
          const delta = e.deltaY < 0 ? 0.35 : -0.35;
          dispatch({ type: 'PINCH_ZOOM', scale: gState.zoomScale + delta });
        }}
      >
        {gState.mode === 'ZoomRaw' ? (
          <img
            src={displayUrl}
            alt={cleanTitle || photo.collectionNumber}
            draggable={false}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain',
              transform: `translate3d(${gState.panX}px, ${gState.panY}px, 0) scale(${gState.zoomScale})`,
              transition: isDragging ? 'none' : 'transform 0.25s var(--spring-smooth)',
            }}
          />
        ) : (
          <div
            key={photo.id}
            className={`photo-swipe-wrap ${isDragging ? 'is-tracking' : ''} ${
              enterDir === 'next' ? 'photo-enter-next' : enterDir === 'prev' ? 'photo-enter-prev' : ''
            }`}
            style={{ transform: `translateX(${swipeTrackX}px)` }}
          >
            <PhotoCard3D
              photo={photo}
              displayUrl={displayUrl}
              rotationY={gState.rotationY}
              rotationX={gState.rotationX}
              isDragging={isDragging && gState.mode === 'Flip3D'}
              maxWidthPx={cardMaxW}
              maxHeightPx={cardMaxH}
              watermarkPreset={activeWatermark}
              onEditBackNote={openBackEditor}
            />
          </div>
        )}
      </div>

      {/* ==================== NON-OVERLAPPING COMPACT BOTTOM ZONE ==================== */}
      <div className={`viewer-bottom-zone ${gState.chromeVisible ? '' : 'is-hidden'}`}>
        {/* Framing Quick Picker Row */}
        {pickingFrames && (
          <div className="row lg-surface" style={{ padding: '6px 8px', borderRadius: 16, justifyContent: 'center' }}>
            {(
              [
                ['borderless', '无界流光'],
                ['crystal', '液态晶砖'],
                ['museum', '美术馆白框'],
                ['polaroid', '暗房胶片纸'],
              ] as Array<[FramingMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={`lg-pill ${photo.framingMode === m ? 'active' : ''}`}
                style={{ padding: '5px 9px', fontSize: '0.72rem' }}
                onClick={() => void onUpdateMeta(photo.id, { framingMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Album Assignment Quick Row */}
        {pickingAlbums && (
          <div className="row lg-surface" style={{ padding: '7px 10px', borderRadius: 16 }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>影集：</span>
            {albums.length === 0 ? (
              <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                请在首页“专题影集”新建影集
              </span>
            ) : (
              albums.map((alb) => {
                const active = photo.albumIds.includes(alb.id);
                return (
                  <button
                    key={alb.id}
                    type="button"
                    className={`lg-pill ${active ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                    onClick={() => {
                      const nextIds = active
                        ? photo.albumIds.filter((id) => id !== alb.id)
                        : [...photo.albumIds, alb.id];
                      void onUpdateMeta(photo.id, { albumIds: nextIds });
                    }}
                  >
                    {alb.name}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Compact 2-Line Museum EXIF Plaque */}
        {gState.mode !== 'ZoomRaw' && (
          <div className="exif-plaque-compact lg-surface">
            <div className="plaque-row-1">
              <div className="plaque-cam">{cameraHeadline}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
                <div className="palette-dots" title="作品提取主色卡">
                  {photo.palette.map((hex, i) => (
                    <i key={`${hex}-${i}`} style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <div className="rating-stars" aria-label="作品星级">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={n <= photo.rating ? 'on' : ''}
                      onClick={() => void onUpdateMeta(photo.id, { rating: n })}
                    >
                      <Star size={12} fill={n <= photo.rating ? '#fde68a' : 'none'} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="plaque-row-2">
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {exifSummary}
              </span>
              <span className="plaque-dim" style={{ flexShrink: 0 }}>
                {photo.width}×{photo.height} · {(photo.byteSize / (1024 * 1024)).toFixed(1)}MB
              </span>
            </div>
          </div>
        )}

        {/* 2-Row Non-Clipped Control Deck (All 7 studio actions fit 360dp simultaneously) */}
        <div className="viewer-controls-card lg-surface">
          <div className="vc-row-primary">
            <div className="mode-toggle">
              <button
                type="button"
                className={`lg-pill ${gState.mode === 'Browse1X' ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'EXIT_3D_MODE' })}
              >
                浏览切图
              </button>
              <button
                type="button"
                className={`lg-pill ${gState.mode === 'Flip3D' ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'TOGGLE_3D_MODE' })}
              >
                <Rotate3d size={12} /> 3D 把玩
              </button>
            </div>

            <button
              type="button"
              className="lg-pill lg-pill-gold"
              style={{ padding: '6px 10px', fontSize: '0.74rem' }}
              onClick={() => dispatch({ type: 'QUICK_FLIP_180' })}
            >
              ↻ 翻面
            </button>

            <button
              type="button"
              className="lg-pill"
              style={{ padding: '6px 9px', fontSize: '0.73rem' }}
              onClick={openBackEditor}
            >
              <Edit3 size={12} /> 背面文字
            </button>
          </div>

          <div className="vc-row-tools">
            <button
              type="button"
              className={`lg-pill ${pickingFrames ? 'active' : ''}`}
              onClick={() => {
                setPickingFrames((v) => !v);
                setPickingAlbums(false);
              }}
            >
              <Frame size={12} /> 装裱
            </button>

            <button
              type="button"
              className={`lg-pill ${pickingAlbums ? 'active' : ''}`}
              onClick={() => {
                setPickingAlbums((v) => !v);
                setPickingFrames(false);
              }}
            >
              <FolderHeart size={12} /> 影集
            </button>

            <button
              type="button"
              className="lg-pill"
              onClick={() => onOpenWatermarkForPhoto(photo)}
            >
              <Stamp size={12} /> 水印导出
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                className="lg-pill btn-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={12} /> 移除
              </button>
            ) : (
              <button
                type="button"
                className="lg-pill btn-danger"
                onClick={async () => {
                  await onDeletePhoto(photo.id);
                  if (photos.length <= 1) onClose();
                  else if (currentIndex >= photos.length - 1) onChangeIndex(currentIndex - 1);
                }}
              >
                确认移除
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ==================== 3D BACKSIDE TYPOGRAPHY STUDIO SHEET ==================== */}
      {editingBack && draftNote && (
        <div className="sheet-overlay" onClick={() => setEditingBack(false)}>
          <div className="sheet-panel lg-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-title">
              <span>定制 3D 相纸背面手记与排版</span>
              <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={() => setEditingBack(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="row">
              <input
                type="text"
                className="glass-input"
                style={{ flex: 1.2 }}
                placeholder="作品标题（选填）"
                value={draftNote.title}
                onChange={(e) => setDraftNote({ ...draftNote, title: e.target.value })}
              />
              <input
                type="text"
                className="glass-input"
                style={{ flex: 0.8 }}
                placeholder="拍摄地点"
                value={draftNote.locationText}
                onChange={(e) => setDraftNote({ ...draftNote, locationText: e.target.value })}
              />
            </div>

            <span className="field-label">按下快门时的感受 / 故事</span>
            <textarea
              rows={3}
              className="glass-textarea"
              placeholder="写下当时的光线、温度或心情..."
              value={draftNote.content}
              onChange={(e) => setDraftNote({ ...draftNote, content: e.target.value })}
            />

            <span className="field-label">字体风格</span>
            <div className="row">
              {(
                [
                  ['serif-cn', '人文宋刻'],
                  ['handwriting', '手写行楷'],
                  ['sans-modern', '现代无衬线'],
                  ['mono-typewriter', '复古打字机'],
                ] as Array<[BackFontFamily, string]>
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  className={`lg-pill ${draftNote.fontFamily === f ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, fontFamily: f })}
                >
                  {label}
                </button>
              ))}
            </div>

            <span className="field-label">字号 · 字重 · 对齐</span>
            <div className="row-between">
              <div className="row">
                {(
                  [
                    ['sm', '精致'],
                    ['md', '标准'],
                    ['lg', '醒目'],
                  ] as const
                ).map(([sz, label]) => (
                  <button
                    key={sz}
                    type="button"
                    className={`lg-pill ${draftNote.fontSize === sz ? 'active' : ''}`}
                    onClick={() => setDraftNote({ ...draftNote, fontSize: sz })}
                  >
                    {label}
                  </button>
                ))}

                <button
                  type="button"
                  className={`lg-pill ${draftNote.bold ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, bold: !draftNote.bold })}
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  className={`lg-pill ${draftNote.italic ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, italic: !draftNote.italic })}
                >
                  <Italic size={14} />
                </button>
              </div>

              <div className="row">
                {(
                  [
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                  ] as const
                ).map(([al, Icon]) => (
                  <button
                    key={al}
                    type="button"
                    className={`lg-pill ${draftNote.textAlign === al ? 'active' : ''}`}
                    onClick={() => setDraftNote({ ...draftNote, textAlign: al })}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>

            <span className="field-label">墨水色彩 & 暗房馆藏邮戳</span>
            <div className="row-between">
              <div className="row">
                {(
                  [
                    ['#FDE68A', '#FDE68A', '香槟金'],
                    ['#F8FAFC', '#F8FAFC', '纯净银白'],
                    ['#FDBA74', '#FDBA74', '胶片暖珀'],
                    ['#BAE6FD', '#BAE6FD', '冰川青'],
                    ['ambient', photo.palette[0], '照片同色'],
                  ] as Array<[BackInkColor, string, string]>
                ).map(([val, swatch, title]) => (
                  <button
                    key={val}
                    type="button"
                    title={title}
                    className={`ink-dot ${draftNote.inkColor === val ? 'active' : ''}`}
                    style={{ backgroundColor: swatch }}
                    onClick={() => setDraftNote({ ...draftNote, inkColor: val })}
                  />
                ))}
              </div>

              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={draftNote.showPostmark}
                  onChange={(e) => setDraftNote({ ...draftNote, showPostmark: e.target.checked })}
                />
                <span>器材日期邮戳</span>
              </label>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="lg-pill" onClick={() => setEditingBack(false)}>
                取消
              </button>
              <button type="button" className="btn-primary" onClick={() => void saveBackEditor()}>
                保存并查看背面
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
