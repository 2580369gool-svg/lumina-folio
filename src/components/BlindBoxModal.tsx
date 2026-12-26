import { Clock, Dices, Eye, Rotate3d, Shuffle, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type { PhotoItem } from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';
import { PhotoCard3D } from './PhotoCard3D';

interface BlindBoxModalProps {
  open: boolean;
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  transitionDir?: 'forward' | 'backward';
  onClose: () => void;
  onInspectInViewer: (photo: PhotoItem) => void;
}

function formatTimeMemoryBadge(ts?: number): string {
  if (!ts) return '暗房无损珍藏光影';
  const diffMs = Math.max(0, Date.now() - ts);
  const days = Math.floor(diffMs / 86_400_000);
  const d = new Date(ts);
  const datePart = Number.isNaN(d.getTime())
    ? ''
    : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  if (days === 0) return `今日新定格的光影 · ${datePart}`;
  return `距今 ${days} 天前的光影记忆 · ${datePart}`;
}

export function BlindBoxModal({
  open,
  photos,
  thumbUrls,
  transitionDir = 'forward',
  onClose,
  onInspectInViewer,
}: BlindBoxModalProps) {
  const [stage, setStage] = useState<'fan' | 'revealed'>('fan');
  const [fanDeck, setFanDeck] = useState<PhotoItem[]>([]);
  const [drawn, setDrawn] = useState<PhotoItem | null>(null);
  const [rotY, setRotY] = useState(0);
  const [shuffleKey, setShuffleKey] = useState(0);

  useBackHandler(open, onClose);
  useScrollLock(open);

  const buildShuffledFan = () => {
    if (photos.length === 0) return;
    const copy = [...photos];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    const count = Math.min(5, Math.max(1, copy.length));
    setFanDeck(copy.slice(0, count));
    setDrawn(null);
    setRotY(0);
    setStage('fan');
    setShuffleKey((k) => k + 1);
    void triggerLightHaptic();
  };

  useEffect(() => {
    if (open && photos.length > 0) {
      buildShuffledFan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || photos.length === 0) return null;

  const activePalette = drawn?.palette ?? fanDeck[0]?.palette ?? ['#f59e0b', '#38bdf8', '#0f172a'];
  const fanCount = fanDeck.length;

  return (
    <div
      className={`blindbox-root ${
        transitionDir === 'backward' ? 'anim-page-enter-prev' : 'anim-page-enter-next'
      }`}
    >
      <AmbientBackdrop palette={activePalette} intensity={1.15} />
      <div className="blindbox-spotlight" />

      <div className="blindbox-head">
        <h2>拾 光 抽 卡</h2>
        <p>
          {stage === 'fan'
            ? '暗房馆藏已洗牌展开 · 凭直觉点选一张唤醒旧日快门记忆'
            : '点击相纸可 3D 翻转背面重温当时的手记心境'}
        </p>
        {stage === 'revealed' && drawn && (
          <div
            className="lg-pill lg-surface"
            style={{ marginTop: 8, fontSize: '0.7rem', color: 'var(--accent-gold)' }}
          >
            <Clock size={11} />
            <span>{formatTimeMemoryBadge(drawn.capturedAt ?? drawn.importedAt)}</span>
          </div>
        )}
      </div>

      {/* STAGE A: 5-Card Fanned Darkroom Shuffle Deck */}
      {stage === 'fan' ? (
        <div
          key={`fan-${shuffleKey}`}
          style={{
            position: 'relative',
            width: '100%',
            height: 330,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3,
          }}
        >
          {fanDeck.map((card, i) => {
            const mid = (fanCount - 1) / 2;
            const rel = i - mid;
            const angle = rel * 12;
            const tx = rel * 38;
            const ty = Math.abs(rel) * 11;

            return (
              <button
                key={`${card.id}-${i}`}
                type="button"
                className="fan-deck-card"
                onClick={() => {
                  void triggerFlipSnapHaptic();
                  setDrawn(card);
                  setRotY(0);
                  setStage('revealed');
                }}
                style={{
                  position: 'absolute',
                  width: 158,
                  height: 232,
                  borderRadius: 16,
                  cursor: 'pointer',
                  border: '1px solid rgba(253, 230, 138, 0.52)',
                  background:
                    'radial-gradient(circle at 50% 34%, rgba(251, 191, 36, 0.2), transparent 62%), linear-gradient(155deg, #1f2435 0%, #0d1018 100%)',
                  boxShadow:
                    'inset 0 1px 1px rgba(255,255,255,0.42), 0 20px 38px rgba(0,0,0,0.65)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '18px 12px',
                  color: '#fef3c7',
                  transform: `translate3d(${tx}px, ${ty}px, 0) rotate(${angle}deg)`,
                  transition: 'transform 0.36s var(--spring-smooth)',
                }}
              >
                <span
                  style={{
                    fontSize: '0.58rem',
                    letterSpacing: '0.18em',
                    color: 'rgba(254, 243, 199, 0.6)',
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  LUMINA ARCHIVE
                </span>

                <div
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: '50%',
                    border: '1px dashed rgba(253, 230, 138, 0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Sparkles size={22} color="#fde68a" />
                </div>

                <span
                  style={{
                    fontSize: '0.68rem',
                    fontFamily: "'Noto Serif SC', serif",
                    color: 'rgba(254, 243, 199, 0.88)',
                  }}
                >
                  轻触揭晓光影
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        drawn && (
          <div
            key={`drawn-${drawn.id}-${shuffleKey}`}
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
              maxWidthPx={Math.min(
                (typeof window !== 'undefined' ? window.innerWidth || 360 : 360) - 36,
                316
              )}
              maxHeightPx={Math.min(
                (typeof window !== 'undefined' ? window.innerHeight || 785 : 785) - 256,
                440
              )}
            />
          </div>
        )
      )}

      {/* Bottom Action Row */}
      <div className="row" style={{ zIndex: 4, justifyContent: 'center' }}>
        {stage === 'revealed' && drawn && (
          <>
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
              onClick={() => buildShuffledFan()}
            >
              <Dices size={16} /> 重新洗牌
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
          </>
        )}

        {stage === 'fan' && (
          <button
            type="button"
            className="lg-pill lg-surface"
            onClick={() => buildShuffledFan()}
          >
            <Shuffle size={14} /> 换一批洗牌
          </button>
        )}

        <button
          type="button"
          className="lg-pill lg-surface icon-btn"
          aria-label="关闭"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
