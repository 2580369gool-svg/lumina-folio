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
import { getPhotoFocalLabel } from '../storage/library-repo';
import { useBackHandler } from '../state/back-stack';
import {
  createInitialViewerState,
  isInColorOsEdgeGuard,
  isShowingBackFace,
  transitionViewerGesture,
  type ViewerGestureEvent,
} from '../state/viewer-gesture-machine';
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

  // Backside live editor fields
  const [draftNote, setDraftNote] = useState<BackSideNote | null>(null);

  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
    time: number;
  } | null>(null);
  const lastTapTimeRef = useRef(0);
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
    setDraftNote({ ...photo.backNote });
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
    const vw = window.innerWidth || 424;
    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activeTouchesRef.current.size === 2) {
      pinchInitDistRef.current = calcTouchDist();
      pinchInitScaleRef.current = gState.zoomScale;
      pointerStartRef.current = null;
      setIsDragging(false);
      setSwipeTrackX(0);
      return;
    }

    if (isInColorOsEdgeGuard(e.clientX, vw)) {
      pointerStartRef.current = null;
      return;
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

    const vw = window.innerWidth || 424;
    if (gState.mode === 'Flip3D') {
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

    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    setIsDragging(false);
    setSwipeTrackX(0);

    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const vw = window.innerWidth || 424;

    if (!start.moved) {
      const now = Date.now();
      if (now - lastTapTimeRef.current < 280) {
        lastTapTimeRef.current = 0;
        dispatch({ type: 'DOUBLE_TAP_RESET' });
      } else {
        lastTapTimeRef.current = now;
        dispatch({ type: 'TAP_STAGE' });
      }
      return;
    }

    if (gState.mode === 'Flip3D') {
      dispatch({ type: 'DRAG_3D_END' });
    } else if (gState.mode === 'Browse1X') {
      dispatch({
        type: 'SWIPE_END',
        startX: start.x,
        deltaX: dx,
        viewportWidth: vw,
      });
    }
  };

  const displayUrl = (gState.mode === 'ZoomRaw' && rawUrl) || thumbUrls[photo.id] || '';
  const focalLabel = getPhotoFocalLabel(photo) ?? '—';
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 412;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 880;
  const cardMaxW = Math.min(viewportW - 44, 420);
  const cardMaxH = Math.min(viewportH * 0.56, 540);
  const onBack = isShowingBackFace(gState.rotationY);

  return (
    <div className="viewer-root">
      <AmbientBackdrop palette={photo.palette} intensity={1.15} />

      {/* ==================== TOP FLOATING LIQUID GLASS CHROME ==================== */}
      <div className={`viewer-chrome top ${gState.chromeVisible ? '' : 'is-hidden'}`}>
        <div className="viewer-topbar">
          <button type="button" className="lg-pill lg-surface" onClick={onClose}>
            <ChevronLeft size={16} /> 返回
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
            <Star size={14} fill={photo.isMasterpiece ? '#fde68a' : 'none'} color="#fde68a" />
            <span>{photo.isMasterpiece ? '代表作' : '设为代表作'}</span>
          </button>
        </div>

        {gState.mode === 'Flip3D' && (
          <div className="mode-hint lg-surface">
            <Rotate3d size={14} color="#fde68a" />
            <span>3D 把玩态 · 左右拖动相纸任意角度翻转{onBack ? '（背面手记）' : ''}</span>
          </div>
        )}
        {gState.mode === 'ZoomRaw' && (
          <div className="mode-hint lg-surface">
            <ZoomIn size={14} color="#7dd3fc" />
            <span>100% 无损原图检视 ({gState.zoomScale.toFixed(1)}x) · 双击画面复位</span>
          </div>
        )}
      </div>

      {/* ==================== INTERACTIVE 3D & RAW ZOOM STAGE ==================== */}
      <div
        className="viewer-stage"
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
            alt={photo.backNote.title || photo.fileName}
            draggable={false}
            style={{
              maxWidth: '94vw',
              maxHeight: '82dvh',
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

      {/* ==================== BOTTOM LIQUID GLASS PLAQUE & ACTION DOCK ==================== */}
      <div className={`viewer-chrome bottom ${gState.chromeVisible ? '' : 'is-hidden'}`}>
        {/* Framing Quick Picker Row */}
        {pickingFrames && (
          <div className="row lg-surface" style={{ padding: '7px 10px', borderRadius: 18, justifyContent: 'center' }}>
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
                style={{ padding: '5px 11px', fontSize: '0.75rem' }}
                onClick={() => void onUpdateMeta(photo.id, { framingMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Album Assignment Quick Row */}
        {pickingAlbums && (
          <div className="row lg-surface" style={{ padding: '8px 12px', borderRadius: 18 }}>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>归入影集：</span>
            {albums.length === 0 ? (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                暂未创建专题影集（可在首页“专题影集”页新建）
              </span>
            ) : (
              albums.map((alb) => {
                const active = photo.albumIds.includes(alb.id);
                return (
                  <button
                    key={alb.id}
                    type="button"
                    className={`lg-pill ${active ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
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

        {/* Museum EXIF Plaque */}
        {gState.mode !== 'ZoomRaw' && (
          <div className="exif-plaque lg-surface">
            <div className="plaque-head">
              <div style={{ minWidth: 0 }}>
                <div className="plaque-title">{photo.backNote.title || photo.collectionNumber}</div>
                <div className="plaque-sub">
                  <span>{[photo.exif.model, photo.exif.lensModel].filter(Boolean).join(' · ') || '原图无损馆藏'}</span>
                  <span>·</span>
                  <span>
                    {photo.width}×{photo.height} ({(photo.byteSize / (1024 * 1024)).toFixed(1)} MB)
                  </span>
                </div>
              </div>

              <div className="palette-dots" title="作品提取主色卡">
                {photo.palette.map((hex, i) => (
                  <i key={`${hex}-${i}`} style={{ backgroundColor: hex }} />
                ))}
              </div>
            </div>

            <div className="exif-grid">
              <div>
                <strong>{focalLabel}</strong>
                <small>等效焦距</small>
              </div>
              <div>
                <strong>{photo.exif.fNumber ? `f/${photo.exif.fNumber}` : '—'}</strong>
                <small>光圈</small>
              </div>
              <div>
                <strong>{photo.exif.exposureTime ?? '—'}</strong>
                <small>快门</small>
              </div>
              <div>
                <strong>{photo.exif.iso ? `ISO ${photo.exif.iso}` : '—'}</strong>
                <small>感光度</small>
              </div>
            </div>

            <div className="plaque-foot">
              <div className="rating-stars" aria-label="作品星级">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={n <= photo.rating ? 'on' : ''}
                    onClick={() => void onUpdateMeta(photo.id, { rating: n })}
                  >
                    <Star size={14} fill={n <= photo.rating ? '#fde68a' : 'none'} />
                  </button>
                ))}
              </div>

              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {photo.backNote.content ? '背面已镌刻拍摄手记' : '轻点“翻面”书写拍摄故事'}
              </span>
            </div>
          </div>
        )}

        {/* Feel-A Mode Capsule & Studio Controls */}
        <div className="action-dock lg-surface hide-scrollbar">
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
              <Rotate3d size={13} /> 3D 把玩
            </button>
          </div>

          <button
            type="button"
            className="lg-pill lg-pill-gold"
            onClick={() => dispatch({ type: 'QUICK_FLIP_180' })}
          >
            ↻ 翻面
          </button>

          <button type="button" className="lg-pill" onClick={openBackEditor}>
            <Edit3 size={13} /> 背面文字
          </button>

          <button
            type="button"
            className={`lg-pill ${pickingFrames ? 'active' : ''}`}
            onClick={() => {
              setPickingFrames((v) => !v);
              setPickingAlbums(false);
            }}
          >
            <Frame size={13} /> 装裱
          </button>

          <button
            type="button"
            className={`lg-pill ${pickingAlbums ? 'active' : ''}`}
            onClick={() => {
              setPickingAlbums((v) => !v);
              setPickingFrames(false);
            }}
          >
            <FolderHeart size={13} /> 影集
          </button>

          <button
            type="button"
            className="lg-pill"
            onClick={() => onOpenWatermarkForPhoto(photo)}
          >
            <Stamp size={13} /> 水印导出
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              className="lg-pill btn-danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 size={13} />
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
              确认移出馆藏
            </button>
          )}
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
                placeholder="作品标题"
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
              rows={4}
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
                <span>加盖器材日期邮戳</span>
              </label>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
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
