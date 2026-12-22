import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import { getPhotoFocalLabel, sanitizeImportedTitle } from '../storage/library-repo';
import type { PhotoItem, SlideshowStyle } from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';

interface DarkroomSlideshowProps {
  open: boolean;
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  intervalSec: 3 | 5 | 8;
  initialStyle?: SlideshowStyle;
  onChangeStyle?: (style: SlideshowStyle) => void;
  onClose: () => void;
}

const SLIDESHOW_STYLES: Array<[SlideshowStyle, string]> = [
  ['kenburns', '呼吸推镜'],
  ['crossfade', '柔和叠化'],
  ['filmSlide', '胶片横移'],
  ['flip3d', '立体翻页'],
];

const ANIM_BY_STYLE: Record<SlideshowStyle, string> = {
  kenburns: 'darkroomBreathe',
  crossfade: 'darkroomCrossfade',
  filmSlide: 'darkroomFilmSlide',
  flip3d: 'darkroomFlip3D',
};

export function DarkroomSlideshow({
  open,
  photos,
  thumbUrls,
  intervalSec,
  initialStyle = 'kenburns',
  onChangeStyle,
  onClose,
}: DarkroomSlideshowProps) {
  const [idx, setIdx] = useState(0);
  const [style, setStyle] = useState<SlideshowStyle>(initialStyle);
  const [hudVisible, setHudVisible] = useState(true);

  useBackHandler(open, onClose);
  useScrollLock(open);

  useEffect(() => {
    setStyle(initialStyle);
  }, [initialStyle]);

  useEffect(() => {
    if (!open || photos.length === 0) return;
    setIdx(0);
    setHudVisible(true);
    const timer = setInterval(() => {
      setIdx((prev) => (prev + 1) % photos.length);
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [open, photos.length, intervalSec]);

  if (!open || photos.length === 0) return null;

  const current = photos[idx % photos.length];
  const url = thumbUrls[current.id] || '';
  const focal = getPhotoFocalLabel(current);
  const animName = ANIM_BY_STYLE[style] || 'darkroomBreathe';

  return (
    <div
      className="darkroom-root"
      onClick={() => setHudVisible((v) => !v)}
      role="presentation"
    >
      <AmbientBackdrop palette={current.palette} intensity={0.95} />

      {/* Top Glass Effect Switcher HUD */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 'calc(var(--safe-top) + 10px)',
          left: 12,
          right: 12,
          zIndex: 6,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6,
          opacity: hudVisible ? 1 : 0,
          pointerEvents: hudVisible ? 'auto' : 'none',
          transition: 'opacity 0.28s ease',
        }}
      >
        <div className="chip-row hide-scrollbar" style={{ flex: 1 }}>
          {SLIDESHOW_STYLES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`lg-pill lg-surface ${style === key ? 'active' : ''}`}
              style={{ padding: '5px 10px', fontSize: '0.72rem' }}
              onClick={() => {
                void triggerLightHaptic();
                setStyle(key);
                onChangeStyle?.(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-label="退出放映厅"
          className="lg-pill lg-surface icon-btn"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <div key={`${current.id}-${idx}-${style}`} className="darkroom-photo">
        {url && (
          <img
            src={url}
            alt={sanitizeImportedTitle(current.backNote.title) || current.collectionNumber}
            draggable={false}
            style={{
              animation: `${animName} ${intervalSec}s ease-in-out both`,
            }}
          />
        )}
      </div>

      <div className="darkroom-caption">
        {[
          sanitizeImportedTitle(current.backNote.title) || current.collectionNumber,
          focal,
          current.backNote.locationText,
        ]
          .filter(Boolean)
          .join('  ·  ')}
      </div>

      <div
        key={`bar-${idx}-${style}`}
        className="darkroom-progress"
        style={{
          animation: `progressRun ${intervalSec}s linear forwards`,
        }}
      />
    </div>
  );
}
