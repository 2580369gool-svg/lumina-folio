import {
  Aperture,
  Camera,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  ImagePlus,
  Radio,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { isInColorOsEdgeGuard, type HeroOriginRect } from '../state/viewer-gesture-machine';
import { getPhotoFocalLabel, sanitizeImportedTitle } from '../storage/library-repo';
import type { Album, GalleryViewMode, PhotoItem, WatermarkPreset } from '../types/library';
import type { TopTab } from './GalleryHeader';
import { WatermarkFloating } from './WatermarkOverlay';

/**
 * Greedy shortest-column height balancer so 2-column masonry never leaves one column empty.
 */
export function distributeMasonryColumns(photos: PhotoItem[]): [PhotoItem[], PhotoItem[]] {
  const left: PhotoItem[] = [];
  const right: PhotoItem[] = [];
  let leftHeight = 0;
  let rightHeight = 0;

  for (const photo of photos) {
    const w = Math.max(1, photo.width || 4);
    const h = Math.max(1, photo.height || 3);
    const normalizedRatio = Math.min(2.4, Math.max(0.45, h / w)) + 0.08;
    if (leftHeight <= rightHeight) {
      left.push(photo);
      leftHeight += normalizedRatio;
    } else {
      right.push(photo);
      rightHeight += normalizedRatio;
    }
  }

  return [left, right];
}

interface GalleryViewsProps {
  activeTab: TopTab;
  allPhotosCount: number;
  hasSamples: boolean;
  photos: PhotoItem[];
  albums: Album[];
  allPhotos: PhotoItem[];
  thumbUrls: Record<string, string>;
  viewMode: GalleryViewMode;
  activeWatermark?: WatermarkPreset;
  onSelectPhoto: (photo: PhotoItem, originRect?: HeroOriginRect) => void;
  onTriggerImport: () => void;
  onTriggerCamera?: () => void;
  onLoadSamples: () => void;
  onClearSamples: () => void;
  onSelectAlbum: (albumId: string) => void;
  onOpenAlbumManager: () => void;
}

function extractRect(el: HTMLElement | null): HeroOriginRect | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function GalleryViews({
  activeTab,
  allPhotosCount,
  hasSamples,
  photos,
  albums,
  allPhotos,
  thumbUrls,
  viewMode,
  activeWatermark,
  onSelectPhoto,
  onTriggerImport,
  onTriggerCamera,
  onLoadSamples,
  onClearSamples,
  onSelectAlbum,
  onOpenAlbumManager,
}: GalleryViewsProps) {
  const [deckIndex, setDeckIndex] = useState(0);
  const [deckDragX, setDeckDragX] = useState(0);
  const deckSwipeRef = useRef<{ id: number; startX: number; startY: number; moved: boolean } | null>(
    null
  );

  const [leftCol, rightCol] = useMemo(() => distributeMasonryColumns(photos), [photos]);

  // Albums Tab View
  if (activeTab === 'albums') {
    return (
      <section className="anim-reveal">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            按旅拍、题材或时间策展你的私人影集
          </span>
          <button type="button" className="lg-pill lg-pill-gold" onClick={onOpenAlbumManager}>
            <FolderPlus size={14} /> 新建 / 管理影集
          </button>
        </div>

        {albums.length === 0 ? (
          <div className="empty-state lg-surface">
            <FolderPlus size={38} color="var(--accent-gold)" />
            <h2>还没有建立专题影集</h2>
            <p>你可以把“川西秋色”、“街头夜雨”、“人像私藏”分成独立专题画册，随时翻阅或单独放映。</p>
            <button type="button" className="btn-primary" onClick={onOpenAlbumManager}>
              <FolderPlus size={16} /> 创建第一本专题影集
            </button>
          </div>
        ) : (
          <div className="album-grid">
            {albums.map((alb) => {
              const memberPhotos = allPhotos.filter((p) => p.albumIds.includes(alb.id));
              const cover =
                allPhotos.find((p) => p.id === alb.coverPhotoId) ?? memberPhotos[0];
              const coverUrl = cover ? thumbUrls[cover.id] : '';
              return (
                <div
                  key={alb.id}
                  className="album-tile"
                  onClick={() => {
                    void triggerLightHaptic();
                    onSelectAlbum(alb.id);
                  }}
                >
                  {coverUrl ? (
                    <img src={coverUrl} alt={alb.name} loading="lazy" draggable={false} />
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-muted)',
                        fontSize: '0.8rem',
                      }}
                    >
                      暂无封面作品
                    </div>
                  )}
                  <div className="album-label lg-surface">
                    <h4>{alb.name}</h4>
                    <p>
                      {memberPhotos.length} 幅作品{alb.description ? ` · ${alb.description}` : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  // Empty Library Sanctuary
  if (allPhotosCount === 0) {
    return (
      <section className="empty-state lg-surface anim-reveal">
        <div className="empty-aperture lg-surface">
          <Aperture size={44} strokeWidth={1.35} />
        </div>
        <h2>你的私人暗房展厅已就绪</h2>
        <p>
          从 OPPO 相册挑选得意之作（支持实况照片与原始 GPS 足迹），或直接调起系统相机全像素直拍入馆。每一张原图均以 100% 原始字节珍藏。
        </p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}>
          <button type="button" className="btn-primary" onClick={onTriggerImport}>
            <ImagePlus size={16} /> 从手机相册导入原图
          </button>
          {onTriggerCamera && (
            <button type="button" className="lg-pill lg-surface" onClick={onTriggerCamera}>
              <Camera size={14} /> 调起相机直拍
            </button>
          )}
          <button type="button" className="lg-pill lg-surface" onClick={onLoadSamples}>
            <Sparkles size={14} color="var(--accent-gold)" /> 载入 3 张样片体验
          </button>
        </div>
      </section>
    );
  }

  if (photos.length === 0) {
    return (
      <section className="empty-state lg-surface anim-reveal">
        <h2>当前筛选条件下暂无作品</h2>
        <p>试试切换上方焦段、实况或专题标签，或继续导入新的代表作。</p>
      </section>
    );
  }

  const safeDeckIdx = Math.min(deckIndex, Math.max(0, photos.length - 1));

  const renderMasonryCard = (photo: PhotoItem) => {
    const url = thumbUrls[photo.id];
    const focal = getPhotoFocalLabel(photo);
    const cleanTitle = sanitizeImportedTitle(photo.backNote.title);

    return (
      <article
        key={photo.id}
        data-photo-card-id={photo.id}
        className="masonry-card anim-reveal"
        style={{ contentVisibility: 'auto' }}
        onClick={(e) => {
          void triggerLightHaptic();
          onSelectPhoto(photo, extractRect(e.currentTarget));
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: `${photo.width || 4} / ${photo.height || 3}`,
          }}
        >
          {url && (
            <img
              src={url}
              alt={cleanTitle || photo.collectionNumber}
              className="card-media"
              loading="lazy"
              draggable={false}
            />
          )}
          {activeWatermark?.enabledInViewer && (
            <WatermarkFloating
              preset={activeWatermark}
              exif={photo.exif}
              mediaW={170}
              mediaH={Math.round(170 * ((photo.height || 3) / Math.max(1, photo.width || 4)))}
            />
          )}
        </div>

        {photo.isLivePhoto && (
          <span className="card-live-pill">
            <Radio size={9} color="#fbbf24" /> 实况
          </span>
        )}

        {photo.isMasterpiece && (
          <span className="card-badge">
            <Star size={10} fill="#fde68a" color="#fde68a" /> 代表作
          </span>
        )}

        {cleanTitle ? (
          <div className="card-title-gradient">
            <span className="title">{cleanTitle}</span>
            <span className="meta">{focal ?? photo.collectionNumber}</span>
          </div>
        ) : (
          <span className="card-micro-pill">{focal ?? photo.collectionNumber}</span>
        )}
      </article>
    );
  };

  return (
    <section>
      {hasSamples && (
        <div
          className="row-between lg-surface"
          style={{ padding: '7px 12px', borderRadius: 14, marginBottom: 12, fontSize: '0.74rem' }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>当前包含体验样片，点照片可全屏扩充与 3D 翻面</span>
          <button
            type="button"
            className="lg-pill"
            style={{ padding: '3px 9px', fontSize: '0.7rem' }}
            onClick={onClearSamples}
          >
            <Trash2 size={12} /> 清空样片
          </button>
        </div>
      )}

      {/* VIEW 1: Balanced 2-Column Original Aspect Ratio Masonry */}
      {viewMode === 'masonry' && (
        <div className="masonry-grid-2col">
          <div className="masonry-col">{leftCol.map(renderMasonryCard)}</div>
          <div className="masonry-col">{rightCol.map(renderMasonryCard)}</div>
        </div>
      )}

      {/* VIEW 2: 3D Stacked Album Deck (Background Stacked Photos Blurred to Spotlight Hero Photo) */}
      {viewMode === 'deck3d' && (
        <div className="anim-reveal">
          <div
            className="deck-stage"
            onPointerDown={(e) => {
              const vw = window.innerWidth || 360;
              if (isInColorOsEdgeGuard(e.clientX, vw)) return;
              deckSwipeRef.current = {
                id: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const st = deckSwipeRef.current;
              if (!st || st.id !== e.pointerId) return;
              const dx = e.clientX - st.startX;
              const dy = e.clientY - st.startY;
              if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
                st.moved = true;
                setDeckDragX(dx * 0.36);
              }
            }}
            onPointerUp={(e) => {
              const st = deckSwipeRef.current;
              deckSwipeRef.current = null;
              setDeckDragX(0);
              if (!st || st.id !== e.pointerId) return;
              const dx = e.clientX - st.startX;
              const dy = e.clientY - st.startY;
              if (Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy)) {
                void triggerLightHaptic();
                if (dx < 0) {
                  setDeckIndex((i) => Math.min(photos.length - 1, i + 1));
                } else {
                  setDeckIndex((i) => Math.max(0, i - 1));
                }
              }
            }}
            onPointerCancel={() => {
              deckSwipeRef.current = null;
              setDeckDragX(0);
            }}
          >
            {photos.map((photo, idx) => {
              const offset = idx - safeDeckIdx;
              if (Math.abs(offset) > 3) return null;
              const url = thumbUrls[photo.id];
              const isPortrait = (photo.height || 1) > (photo.width || 1);
              const aspect = `${photo.width || 4} / ${photo.height || 3}`;
              const tx = offset * 38 + (offset === 0 ? deckDragX : deckDragX * 0.35);
              const tz = -Math.abs(offset) * 95;
              const ry = offset * -14;
              const absOff = Math.abs(offset);
              const opacity = offset === 0 ? 1 : Math.max(0.24, 0.76 - absOff * 0.22);
              const depthFilter =
                offset === 0
                  ? 'none'
                  : `blur(${Math.min(7, absOff * 3.2).toFixed(1)}px) brightness(${Math.max(0.48, 0.74 - absOff * 0.12).toFixed(2)})`;

              return (
                <div
                  key={photo.id}
                  data-photo-card-id={photo.id}
                  className="deck-card"
                  style={{
                    width: isPortrait ? 'auto' : 'min(82vw, 330px)',
                    height: isPortrait ? 'min(46vh, 390px)' : 'auto',
                    aspectRatio: aspect,
                    zIndex: 20 - absOff,
                    opacity,
                    filter: depthFilter,
                    boxShadow:
                      offset === 0
                        ? '0 26px 56px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(253, 230, 138, 0.35)'
                        : '0 14px 30px rgba(0, 0, 0, 0.45)',
                    transition:
                      deckDragX !== 0
                        ? 'opacity 0.25s ease, filter 0.32s ease'
                        : 'transform 0.44s var(--spring-smooth), opacity 0.35s ease, filter 0.35s ease',
                    transform: `translate(-50%, -50%) translate3d(${tx}px, 0, ${tz}px) rotateY(${ry}deg)`,
                  }}
                  onClick={(e) => {
                    void triggerLightHaptic();
                    if (offset === 0) {
                      onSelectPhoto(photo, extractRect(e.currentTarget));
                    } else {
                      setDeckIndex(idx);
                    }
                  }}
                >
                  {url && (
                    <img
                      src={url}
                      alt={sanitizeImportedTitle(photo.backNote.title) || photo.collectionNumber}
                      draggable={false}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {photos[safeDeckIdx] && (
            <div className="deck-meta">
              <h3>
                {sanitizeImportedTitle(photos[safeDeckIdx].backNote.title) ||
                  photos[safeDeckIdx].collectionNumber}
              </h3>
              <p>
                {photos[safeDeckIdx].collectionNumber} ·{' '}
                {getPhotoFocalLabel(photos[safeDeckIdx]) ?? 'RAW ORIGINAL'} · 左右划动叠化切卡 / 点主图全屏检视
              </p>
              <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
                <button
                  type="button"
                  className="lg-pill lg-surface"
                  disabled={safeDeckIdx === 0}
                  onClick={() => setDeckIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft size={15} /> 上一幅
                </button>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '0 8px' }}>
                  {safeDeckIdx + 1} / {photos.length}
                </span>
                <button
                  type="button"
                  className="lg-pill lg-surface"
                  disabled={safeDeckIdx >= photos.length - 1}
                  onClick={() => setDeckIndex((i) => Math.min(photos.length - 1, i + 1))}
                >
                  下一幅 <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: Darkroom Contact Sheet */}
      {viewMode === 'contactSheet' && (
        <div className="contact-grid anim-reveal">
          {photos.map((photo) => {
            const url = thumbUrls[photo.id];
            return (
              <div
                key={photo.id}
                data-photo-card-id={photo.id}
                className="contact-cell"
                onClick={(e) => {
                  void triggerLightHaptic();
                  onSelectPhoto(photo, extractRect(e.currentTarget));
                }}
              >
                {url && <img src={url} alt={photo.collectionNumber} loading="lazy" draggable={false} />}
                <span className="frame-no">{photo.collectionNumber}</span>
                {photo.isMasterpiece && (
                  <span className="frame-star">
                    <Star size={10} fill="#fde68a" color="#fde68a" />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
