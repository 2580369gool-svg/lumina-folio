import { Edit3 } from 'lucide-react';
import { getPhotoFocalLabel } from '../storage/library-repo';
import type { BackFontFamily, PhotoItem, WatermarkPreset } from '../types/library';
import { WatermarkBar, watermarkBarHeight, WatermarkFloating } from './WatermarkOverlay';

interface PhotoCard3DProps {
  photo: PhotoItem;
  displayUrl: string;
  rotationY: number;
  rotationX: number;
  isDragging?: boolean;
  maxWidthPx?: number;
  maxHeightPx?: number;
  watermarkPreset?: WatermarkPreset;
  onEditBackNote?: () => void;
}

const FONT_CLASS_MAP: Record<BackFontFamily, string> = {
  'serif-cn': 'bf-serif-cn',
  handwriting: 'bf-handwriting',
  'sans-modern': 'bf-sans-modern',
  'mono-typewriter': 'bf-mono-typewriter',
};

const FONT_SIZE_MAP: Record<'sm' | 'md' | 'lg', string> = {
  sm: '0.86rem',
  md: '1rem',
  lg: '1.18rem',
};

function formatCaptureDate(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function PhotoCard3D({
  photo,
  displayUrl,
  rotationY,
  rotationX,
  isDragging = false,
  maxWidthPx = 356,
  maxHeightPx = 500,
  watermarkPreset,
  onEditBackNote,
}: PhotoCard3DProps) {
  const rawW = photo.width || 4;
  const rawH = photo.height || 3;
  const scale = Math.min(maxWidthPx / rawW, maxHeightPx / rawH);
  const mediaW = Math.max(210, Math.round(rawW * scale));
  const mediaH = Math.max(210, Math.round(rawH * scale));

  const showWm = Boolean(watermarkPreset?.enabledInViewer);
  const wmBarH = showWm && watermarkPreset ? watermarkBarHeight(watermarkPreset, mediaW, mediaH) : 0;

  const framingPad =
    photo.framingMode === 'museum'
      ? { w: 36, h: 46, radius: 6 }
      : photo.framingMode === 'polaroid'
        ? { w: 24, h: 56, radius: 10 }
        : photo.framingMode === 'crystal'
          ? { w: 22, h: 22, radius: 22 }
          : { w: 0, h: 0, radius: 18 };

  const cardW = mediaW + framingPad.w;
  const cardH = mediaH + wmBarH + framingPad.h;

  const glareAngle = 115 + (((rotationY % 360) + 360) % 360) * 0.42;
  const note = photo.backNote;
  const resolvedInk = note.inkColor === 'ambient' ? photo.palette[0] || '#FDE68A' : note.inkColor;
  const focalLabel = getPhotoFocalLabel(photo);
  const dateStr = formatCaptureDate(photo.capturedAt ?? photo.importedAt);

  return (
    <div className="stage-3d-perspective">
      <div
        className={`photo-slab-3d ${isDragging ? 'is-dragging' : ''}`}
        style={{
          width: cardW,
          height: cardH,
          transform: `rotateY(${rotationY}deg) rotateX(${rotationX}deg)`,
        }}
      >
        {/* Physical Paper Edge Thickness Slabs */}
        <div className="photo-slab-edge-l" />
        <div className="photo-slab-edge-r" />

        {/* ==================== FRONT FACE ==================== */}
        <div
          className={`photo-slab-face frame-${photo.framingMode}`}
          style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <div
            className="frame-inner-media"
            style={{
              width: mediaW,
              height: mediaH + wmBarH,
              position: 'relative',
              background: '#090b10',
            }}
          >
            <div style={{ width: mediaW, height: mediaH, position: 'relative', overflow: 'hidden' }}>
              {displayUrl && (
                <img
                  src={displayUrl}
                  alt={note.title || photo.fileName}
                  draggable={false}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              {showWm && watermarkPreset && (
                <WatermarkFloating
                  preset={watermarkPreset}
                  exif={photo.exif}
                  mediaW={mediaW}
                  mediaH={mediaH}
                />
              )}

              {/* Angle-reactive Specular Glare Sheen */}
              <div
                aria-hidden
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  mixBlendMode: 'screen',
                  opacity: 0.55,
                  background: `linear-gradient(${glareAngle}deg, transparent 22%, rgba(255,255,255,0.24) 48%, transparent 74%)`,
                }}
              />
            </div>

            {showWm && watermarkPreset && wmBarH > 0 && (
              <WatermarkBar preset={watermarkPreset} exif={photo.exif} width={mediaW} height={wmBarH} />
            )}
          </div>

          {photo.framingMode === 'museum' && (
            <div className="museum-caption">
              {note.title || photo.collectionNumber} · {dateStr}
            </div>
          )}

          {photo.framingMode === 'polaroid' && (
            <div className="polaroid-caption">
              <span>{photo.exif.model ?? 'ARCHIVE RAW'}</span>
              <span>
                {[focalLabel, photo.exif.fNumber ? `f/${photo.exif.fNumber}` : ''].filter(Boolean).join(' ') ||
                  photo.collectionNumber}
              </span>
            </div>
          )}
        </div>

        {/* ==================== 3D BACKSIDE (DARKROOM PAPER NOTE) ==================== */}
        <div
          className="photo-slab-back back-paper"
          style={{
            borderRadius: framingPad.radius,
            ['--back-tint' as string]: `${photo.palette[0]}33`,
          }}
        >
          {note.showPostmark && (
            <div className="back-postmark">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'rgba(255,255,255,0.92)' }}>
                  {[dateStr, note.locationText].filter(Boolean).join(' · ') || '私人暗房珍藏'}
                </div>
                <div
                  style={{
                    fontSize: '0.64rem',
                    color: 'var(--text-muted)',
                    marginTop: 2,
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  {[
                    photo.exif.model,
                    focalLabel,
                    photo.exif.fNumber ? `f/${photo.exif.fNumber}` : '',
                    photo.exif.exposureTime,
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
              fontSize: FONT_SIZE_MAP[note.fontSize],
              fontWeight: note.bold ? 700 : undefined,
              fontStyle: note.italic ? 'italic' : 'normal',
            }}
          >
            {note.title && <div className="back-title">{note.title}</div>}
            <div className="back-content">
              {note.content
                ? `“${note.content}”`
                : '这张照片的背面还是空白的——点击下方“编辑背面手记”，写下按下快门那一刻的光影与感受。'}
            </div>
          </div>

          <div className="back-foot">
            <span>
              {photo.width}×{photo.height} · {(photo.byteSize / (1024 * 1024)).toFixed(2)} MB RAW
            </span>
            {onEditBackNote && (
              <button
                type="button"
                className="lg-pill"
                style={{ padding: '3px 10px', fontSize: '0.68rem' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onEditBackNote();
                }}
              >
                <Edit3 size={11} /> 编辑背面手记
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
