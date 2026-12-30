import { Edit3, Palette } from 'lucide-react';
import { memo, useEffect, useRef, type RefObject } from 'react';
import {
  buildFallbackPaletteEntry,
  type ColorFamily,
  type PhotoPaletteEntry,
} from '../media/palette-extractor';
import { getPhotoFocalLabel, sanitizeImportedTitle } from '../storage/library-repo';
import type { BackFontFamily, PhotoItem } from '../types/library';

interface PhotoCard3DProps {
  photo: PhotoItem;
  displayUrl: string;
  rotationY: number;
  rotationX: number;
  isDragging?: boolean;
  maxWidthPx?: number;
  maxHeightPx?: number;
  slabRef?: RefObject<HTMLDivElement | null>;
  glareRef?: RefObject<HTMLDivElement | null>;
  liveVideoUrl?: string | null;
  playingLive?: boolean;
  liveMuted?: boolean;
  onLiveEnded?: () => void;
  onEditBackNote?: () => void;
  paletteEntry?: PhotoPaletteEntry;
  onCopyColorHex?: (hex: string) => void;
  onExploreSimilarColor?: (family: ColorFamily) => void;
  /** Skip mounting the 3D backside DOM during the initial 300ms hero FLIP flight to avoid cold-open frame drops. */
  deferBackFace?: boolean;
}

const FONT_CLASS_MAP: Record<BackFontFamily, string> = {
  'serif-cn': 'bf-serif-cn',
  handwriting: 'bf-handwriting',
  'sans-modern': 'bf-sans-modern',
  'mono-typewriter': 'bf-mono-typewriter',
};

const FONT_SIZE_MAP: Record<'sm' | 'md' | 'lg', string> = {
  sm: '0.82rem',
  md: '0.94rem',
  lg: '1.1rem',
};

function formatCaptureDate(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export const PhotoCard3D = memo(function PhotoCard3D({
  photo,
  displayUrl,
  rotationY,
  rotationX,
  isDragging = false,
  maxWidthPx = 336,
  maxHeightPx = 440,
  slabRef,
  glareRef,
  liveVideoUrl,
  playingLive = false,
  liveMuted = false,
  onLiveEnded,
  onEditBackNote,
  paletteEntry,
  onCopyColorHex,
  onExploreSimilarColor,
  deferBackFace = false,
}: PhotoCard3DProps) {
  const framingPad =
    photo.framingMode === 'museum'
      ? { w: 28, h: 40, radius: 6 }
      : photo.framingMode === 'polaroid'
        ? { w: 20, h: 48, radius: 10 }
        : photo.framingMode === 'crystal'
          ? { w: 20, h: 20, radius: 20 }
          : { w: 0, h: 0, radius: 14 };

  const rawW = photo.width || 4;
  const rawH = photo.height || 3;
  const availMediaW = Math.max(80, maxWidthPx - framingPad.w);
  const availMediaH = Math.max(80, maxHeightPx - framingPad.h);
  const scale = Math.min(availMediaW / rawW, availMediaH / rawH);
  const mediaW = Math.max(1, Math.round(rawW * scale));
  const mediaH = Math.max(1, Math.round(rawH * scale));

  const cardW = mediaW + framingPad.w;
  const cardH = mediaH + framingPad.h;
  const resolvedPalette = paletteEntry ?? buildFallbackPaletteEntry(photo);

  const glareAngle = 115 + (((rotationY % 360) + 360) % 360) * 0.42;
  const tiltIntensity = Math.max(
    Math.abs(Math.sin((rotationY * Math.PI) / 180)),
    Math.abs(Math.sin((rotationX * Math.PI) / 180))
  );
  const glareOpacity = Number((tiltIntensity * 0.24).toFixed(3));
  const note = photo.backNote;
  const cleanTitle = sanitizeImportedTitle(note.title, photo.fileName);
  const resolvedInk = note.inkColor === 'ambient' ? photo.palette[0] || '#FDE68A' : note.inkColor;
  const focalLabel = getPhotoFocalLabel(photo);
  const dateStr = formatCaptureDate(photo.capturedAt ?? photo.importedAt);
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (playingLive && liveVideoUrl && videoElRef.current) {
      const v = videoElRef.current;
      const p = v.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          v.muted = true;
          v.play?.().catch(() => undefined);
        });
      }
    }
  }, [playingLive, liveVideoUrl]);

  const effectiveFontSize =
    note.content && note.content.length > 140
      ? '0.76rem'
      : FONT_SIZE_MAP[note.fontSize];

  return (
    <div className="stage-3d-perspective" style={{ touchAction: 'none' }}>
      <div
        ref={slabRef}
        className={`photo-slab-3d ${isDragging ? 'is-dragging' : ''}`}
        style={{
          width: cardW,
          height: cardH,
          touchAction: 'none',
          transform: `rotateY(${rotationY}deg) rotateX(${rotationX}deg)`,
        }}
      >
        {/* ==================== FRONT 3D PLANE (z = +1px, clean artifact-free edges) ==================== */}
        <div className="slab-plane-front" style={{ touchAction: 'none' }}>
          <div
            className={`frame-${photo.framingMode}`}
            style={{
              width: '100%',
              height: '100%',
              position: 'relative',
              overflow: 'hidden',
              touchAction: 'none',
            }}
          >
            <div
              className="frame-inner-media"
              style={{
                width: mediaW,
                height: mediaH,
                position: 'relative',
                background: '#090b10',
              }}
            >
              <div style={{ width: mediaW, height: mediaH, position: 'relative', overflow: 'hidden' }}>
                {displayUrl && (
                  <img
                    src={displayUrl}
                    alt={cleanTitle || photo.collectionNumber}
                    decoding="async"
                    draggable={false}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      display: 'block',
                      pointerEvents: 'none',
                    }}
                  />
                )}
                {playingLive && liveVideoUrl && (
                  <video
                    ref={videoElRef}
                    className="live-photo-video"
                    src={liveVideoUrl}
                    autoPlay
                    playsInline
                    webkit-playsinline="true"
                    controls={false}
                    disablePictureInPicture
                    disableRemotePlayback
                    controlsList="nodownload noplaybackrate nofullscreen"
                    muted={liveMuted}
                    onEnded={onLiveEnded}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      background: 'transparent',
                      pointerEvents: 'none',
                      animation: 'fadeIn 0.22s ease both',
                    }}
                  />
                )}
                <div
                  ref={glareRef}
                  aria-hidden
                  data-testid="slab-glare"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    opacity: glareOpacity,
                    background: `linear-gradient(${glareAngle}deg, transparent 24%, rgba(255,255,255,0.28) 48%, transparent 72%)`,
                  }}
                />
              </div>
            </div>

            {photo.framingMode === 'museum' && (
              <div className="museum-caption">
                {cleanTitle || photo.collectionNumber} · {dateStr}
              </div>
            )}

            {photo.framingMode === 'polaroid' && (
              <div className="polaroid-caption">
                <span>{photo.exif.model ?? 'ARCHIVE RAW'}</span>
                <span>
                  {[focalLabel, photo.exif.fNumber ? `f/${photo.exif.fNumber}` : '']
                    .filter(Boolean)
                    .join(' ') || photo.collectionNumber}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* ==================== BACK 3D PLANE (rotateY(180deg) translateZ(1px), FULL-SURFACE DRAGGABLE) ==================== */}
        {!deferBackFace && (
        <div className="slab-plane-back" style={{ touchAction: 'none' }}>
          <div
            className="back-paper"
            style={{
              borderRadius: framingPad.radius,
              touchAction: 'none',
              ['--back-tint' as string]: `${photo.palette[0]}36`,
            }}
          >
            {note.showPostmark && (
              <div className="back-postmark" style={{ pointerEvents: 'none' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'rgba(255,255,255,0.92)' }}>
                    {[dateStr, note.locationText].filter(Boolean).join(' · ') || '私人暗房珍藏'}
                  </div>
                  <div
                    style={{
                      fontSize: '0.6rem',
                      color: 'rgba(248,250,252,0.52)',
                      marginTop: 2,
                      fontFamily: "'JetBrains Mono', monospace",
                    }}
                  >
                    {[
                      photo.exif.model,
                      focalLabel,
                      photo.exif.fNumber ? `f/${photo.exif.fNumber}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || '100% ORIGINAL BYTES'}
                  </div>
                </div>

                <div className="back-stamp">
                  <div>馆藏</div>
                  <strong>{photo.collectionNumber}</strong>
                </div>
              </div>
            )}

            <div
              className={`back-body ${FONT_CLASS_MAP[note.fontFamily]}`}
              style={{
                textAlign: note.textAlign,
                color: resolvedInk,
                fontSize: effectiveFontSize,
                fontWeight: note.bold ? 700 : undefined,
                fontStyle: note.italic ? 'italic' : 'normal',
                overflow: 'hidden',
                pointerEvents: 'none',
              }}
            >
              {cleanTitle && <div className="back-title">{cleanTitle}</div>}
              <div className="back-content">
                {note.content
                  ? `“${note.content}”`
                  : '相纸背面尚留空白——轻点下方「编辑手记」，记录按下快门那一刻的光线与心境。'}
              </div>
            </div>

            <div className="back-palette-bar">
              <div className="back-palette-swatches" role="group" aria-label="作品五色色卡">
                {resolvedPalette.swatches.map((hex, sIdx) => (
                  <button
                    key={`${hex}-${sIdx}`}
                    type="button"
                    className="back-swatch-btn"
                    title={`复制色值 ${hex.toUpperCase()}`}
                    aria-label={`复制色值 ${hex.toUpperCase()}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopyColorHex?.(hex.toUpperCase());
                    }}
                  >
                    <i style={{ backgroundColor: hex }} />
                  </button>
                ))}
              </div>
              {onExploreSimilarColor && (
                <button
                  type="button"
                  className="back-spectrum-link"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onExploreSimilarColor(resolvedPalette.family);
                  }}
                >
                  <Palette size={10} />
                  <span>同色系</span>
                </button>
              )}
            </div>

            <div className="back-foot">
              <span style={{ pointerEvents: 'none' }}>
                {photo.width}×{photo.height} · {(photo.byteSize / (1024 * 1024)).toFixed(1)}MB
              </span>
              {onEditBackNote && (
                <button
                  type="button"
                  className="lg-pill lg-pill-gold"
                  style={{ padding: '4px 10px', fontSize: '0.68rem', touchAction: 'manipulation' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditBackNote();
                  }}
                >
                  <Edit3 size={11} /> 编辑手记
                </button>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
});
