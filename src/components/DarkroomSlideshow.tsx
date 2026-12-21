import { useEffect, useState } from 'react';
import { getPhotoFocalLabel, sanitizeImportedTitle } from '../storage/library-repo';
import { useBackHandler } from '../state/back-stack';
import type { PhotoItem } from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';

interface DarkroomSlideshowProps {
  open: boolean;
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  intervalSec: 3 | 5 | 8;
  onClose: () => void;
}

export function DarkroomSlideshow({
  open,
  photos,
  thumbUrls,
  intervalSec,
  onClose,
}: DarkroomSlideshowProps) {
  const [idx, setIdx] = useState(0);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open || photos.length === 0) return;
    setIdx(0);
    const timer = setInterval(() => {
      setIdx((prev) => (prev + 1) % photos.length);
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [open, photos.length, intervalSec]);

  if (!open || photos.length === 0) return null;

  const current = photos[idx % photos.length];
  const url = thumbUrls[current.id] || '';
  const focal = getPhotoFocalLabel(current);

  return (
    <div className="darkroom-root" onClick={onClose} role="presentation">
      <AmbientBackdrop palette={current.palette} intensity={0.95} />
      <div className="darkroom-hint">暗房放映厅 · 轻触屏幕任意位置退出</div>

      <div key={`${current.id}-${idx}`} className="darkroom-photo">
        {url && (
          <img
            src={url}
            alt={current.backNote.title || current.fileName}
            style={{
              animation: `darkroomBreathe ${intervalSec}s ease-in-out both`,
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
        key={`bar-${idx}`}
        className="darkroom-progress"
        style={{
          animation: `progressRun ${intervalSec}s linear forwards`,
        }}
      />
    </div>
  );
}
