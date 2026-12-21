import { Dices, Eye, Rotate3d, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import { useBackHandler } from '../state/back-stack';
import type { PhotoItem } from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';
import { PhotoCard3D } from './PhotoCard3D';

interface BlindBoxModalProps {
  open: boolean;
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  onClose: () => void;
  onInspectInViewer: (photo: PhotoItem) => void;
}

export function BlindBoxModal({
  open,
  photos,
  thumbUrls,
  onClose,
  onInspectInViewer,
}: BlindBoxModalProps) {
  const [drawn, setDrawn] = useState<PhotoItem | null>(null);
  const [rotY, setRotY] = useState(0);
  const [drawKey, setDrawKey] = useState(0);

  useBackHandler(open, onClose);

  const pickRandom = (excludeId?: string) => {
    if (photos.length === 0) return;
    const pool = photos.length > 1 ? photos.filter((p) => p.id !== excludeId) : photos;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setDrawn(chosen);
    setRotY(0);
    setDrawKey((k) => k + 1);
    void triggerLightHaptic();
  };

  useEffect(() => {
    if (open && photos.length > 0) {
      pickRandom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !drawn) return null;

  return (
    <div className="blindbox-root">
      <AmbientBackdrop palette={drawn.palette} intensity={1.2} />
      <div className="blindbox-spotlight" />

      <div className="blindbox-head">
        <h2>拾 光 抽 卡</h2>
        <p>在旧日光影里重逢一幅馆藏 · 点击翻面重温当时的感受</p>
      </div>

      <div
        key={drawKey}
        className="anim-blindbox"
        onClick={() => {
          setRotY((r) => r + 180);
          void triggerFlipSnapHaptic();
        }}
        style={{ cursor: 'pointer', zIndex: 3 }}
      >
        <PhotoCard3D
          photo={drawn}
          displayUrl={thumbUrls[drawn.id] || ''}
          rotationY={rotY}
          rotationX={0}
          maxWidthPx={Math.min((typeof window !== 'undefined' ? window.innerWidth || 360 : 360) - 36, 316)}
          maxHeightPx={Math.min((typeof window !== 'undefined' ? window.innerHeight || 785 : 785) - 236, 460)}
        />
      </div>

      <div className="row" style={{ zIndex: 4, justifyContent: 'center' }}>
        <button
          type="button"
          className="lg-pill lg-surface"
          onClick={() => {
            setRotY((r) => r + 180);
            void triggerFlipSnapHaptic();
          }}
        >
          <Rotate3d size={15} /> 翻转正/背面
        </button>

        <button
          type="button"
          className="btn-primary"
          onClick={() => pickRandom(drawn.id)}
        >
          <Dices size={16} /> 再抽一幅
        </button>

        <button
          type="button"
          className="lg-pill lg-surface"
          onClick={() => {
            onClose();
            onInspectInViewer(drawn);
          }}
        >
          <Eye size={15} /> 沉浸检视
        </button>

        <button type="button" className="lg-pill lg-surface icon-btn" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
