import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SpringModal } from '../motion/spring';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type { ImportRitualState } from '../state/use-library-store';
import { sanitizeImportedTitle } from '../storage/library-repo';
import type { BackFontFamily, BackInkColor, BackSideNote } from '../types/library';

interface ImportRitualOverlayProps {
  ritual: ImportRitualState | null;
  thumbUrls: Record<string, string>;
  autoPopupEnabled: boolean;
  onToggleAutoPopup: (enabled: boolean) => void;
  onSaveNote: (photoId: string, patch: Partial<BackSideNote>) => Promise<void>;
  onDismiss: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function ImportRitualOverlay({
  ritual,
  thumbUrls,
  autoPopupEnabled,
  onToggleAutoPopup,
  onSaveNote,
  onDismiss,
}: ImportRitualOverlayProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [applyToAllBatch, setApplyToAllBatch] = useState(false);
  const [title, setTitle] = useState('');
  const [locationText, setLocationText] = useState('');
  const [content, setContent] = useState('');
  const [fontFamily, setFontFamily] = useState<BackFontFamily>('serif-cn');
  const [inkColor, setInkColor] = useState<BackInkColor>('#FDE68A');

  useBackHandler(Boolean(ritual?.showFeelingModal), onDismiss);
  useScrollLock(Boolean(ritual?.showFeelingModal));

  const photos = ritual?.importedPhotos ?? [];
  const currentPhoto = photos[Math.min(activeIdx, Math.max(0, photos.length - 1))];

  useEffect(() => {
    if (!ritual) return;
    setActiveIdx(0);
    setApplyToAllBatch(false);
    const first = ritual.importedPhotos[0];
    if (first) {
      setTitle(sanitizeImportedTitle(first.backNote.title));
      setLocationText(first.backNote.locationText || '');
      setContent(first.backNote.content || '');
      setFontFamily(first.backNote.fontFamily || 'serif-cn');
      setInkColor(first.backNote.inkColor || '#FDE68A');
    }

    if (!ritual.showFeelingModal) {
      const timer = setTimeout(() => onDismiss(), 1850);
      return () => clearTimeout(timer);
    }
  }, [ritual, onDismiss]);

  const particles = useMemo(() => {
    if (!ritual) return [];
    const colors = ritual.confettiColors;
    const items: Array<{
      id: string;
      side: 'left' | 'right';
      color: string;
      tx: string;
      ty: string;
      rot: string;
      delay: string;
    }> = [];
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const side = sideIdx === 0 ? 'left' : 'right';
      const dir = sideIdx === 0 ? 1 : -1;
      for (let i = 0; i < 24; i++) {
        items.push({
          id: `${side}-${i}`,
          side,
          color: colors[i % colors.length],
          tx: `${Math.round(dir * (45 + ((i * 37) % 210)))}px`,
          ty: `${-Math.round(130 + ((i * 53) % 290))}px`,
          rot: `${Math.round((i % 2 === 0 ? 1 : -1) * (180 + ((i * 41) % 360)))}deg`,
          delay: `${(i % 6) * 35}ms`,
        });
      }
    }
    return items;
  }, [ritual]);

  if (!ritual) return null;

  const selectPhotoIndex = (nextIdx: number) => {
    const target = photos[nextIdx];
    if (!target) return;
    setActiveIdx(nextIdx);
    setTitle(sanitizeImportedTitle(target.backNote.title));
    setLocationText(target.backNote.locationText || '');
    setContent(target.backNote.content || '');
  };

  const handleSave = async () => {
    if (!currentPhoto) {
      onDismiss();
      return;
    }
    const patch: Partial<BackSideNote> = {
      title: title.trim() || currentPhoto.backNote.title,
      locationText: locationText.trim(),
      content: content.trim(),
      fontFamily,
      inkColor,
    };

    if (photos.length > 1 && applyToAllBatch) {
      for (const p of photos) {
        await onSaveNote(p.id, {
          ...patch,
          title: title.trim() || p.backNote.title,
        });
      }
      onDismiss();
      return;
    }

    await onSaveNote(currentPhoto.id, patch);
    if (activeIdx < photos.length - 1) {
      selectPhotoIndex(activeIdx + 1);
    } else {
      onDismiss();
    }
  };

  return (
    <>
      {/* Dual-side Champagne Gold + Photo Ambient Palette Confetti Cannon */}
      <div data-testid="confetti-ritual" aria-hidden>
        {particles.map((p) => (
          <span
            key={p.id}
            className="confetti-particle"
            style={{
              backgroundColor: p.color,
              left: p.side === 'left' ? '18px' : undefined,
              right: p.side === 'right' ? '18px' : undefined,
              bottom: 'calc(var(--safe-bottom) + 52px)',
              animationDelay: p.delay,
              ['--cf-x' as string]: p.tx,
              ['--cf-y' as string]: p.ty,
              ['--cf-r' as string]: p.rot,
            }}
          />
        ))}
      </div>

      <SpringModal
        open={Boolean(ritual.showFeelingModal && currentPhoto)}
        onClose={onDismiss}
        closeOnBackdrop={false}
        role="dialog"
        ariaLabel="拍摄感受手记"
      >
        {currentPhoto && (
          <>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div className="row">
                <Sparkles size={16} color="#fde68a" />
                <span className="ritual-badge">
                  100% 无损原图已入馆 · {formatBytes(currentPhoto.byteSize)}
                </span>
              </div>
              <button type="button" className="lg-pill icon-btn" aria-label="关闭" onClick={onDismiss}>
                <X size={16} />
              </button>
            </div>

            <div className="row" style={{ marginBottom: 14, flexWrap: 'nowrap' }}>
              {thumbUrls[currentPhoto.id] && (
                <img src={thumbUrls[currentPhoto.id]} alt="" className="ritual-thumb" />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ fontFamily: "'Noto Serif SC', serif", fontSize: '1.05rem' }}>
                  拍下这张照片时，你是什么感受？
                </h3>
                <p style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                  写下的文字会直接镌刻进这张 3D 相纸的背面（{currentPhoto.collectionNumber}）
                </p>
              </div>
            </div>

            {photos.length > 1 && (
              <div
                className="row-between lg-surface"
                style={{ padding: '7px 11px', borderRadius: 12, marginBottom: 10, fontSize: '0.75rem' }}
              >
                <div className="row">
                  <button
                    type="button"
                    className="lg-pill"
                    style={{ padding: '3px 8px' }}
                    disabled={activeIdx === 0}
                    onClick={() => selectPhotoIndex(activeIdx - 1)}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span>
                    本批第 {activeIdx + 1} / {photos.length} 张
                  </span>
                  <button
                    type="button"
                    className="lg-pill"
                    style={{ padding: '3px 8px' }}
                    disabled={activeIdx >= photos.length - 1}
                    onClick={() => selectPhotoIndex(activeIdx + 1)}
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>

                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={applyToAllBatch}
                    onChange={(e) => setApplyToAllBatch(e.target.checked)}
                  />
                  <span>同步应用到本批全部</span>
                </label>
              </div>
            )}

            <div className="row" style={{ marginBottom: 10 }}>
              <input
                type="text"
                className="glass-input"
                style={{ flex: 1.2 }}
                placeholder="作品标题（可选）"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <input
                type="text"
                className="glass-input"
                style={{ flex: 0.8 }}
                placeholder="拍摄地点（可选）"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
              />
            </div>

            <textarea
              rows={4}
              className="glass-textarea"
              placeholder="写下按下快门那一刻的感受、光影或故事..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />

            <div className="row-between" style={{ marginTop: 12 }}>
              <div className="row">
                {(
                  [
                    ['serif-cn', '宋刻'],
                    ['handwriting', '手写'],
                    ['sans-modern', '现代'],
                    ['mono-typewriter', '打字机'],
                  ] as const
                ).map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    className={`lg-pill ${fontFamily === f ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.74rem' }}
                    onClick={() => setFontFamily(f)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="row">
                {(['#FDE68A', '#F8FAFC', '#FDBA74', '#BAE6FD'] as const).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`墨水颜色 ${hex}`}
                    className={`ink-dot ${inkColor === hex ? 'active' : ''}`}
                    style={{ width: 20, height: 20, backgroundColor: hex }}
                    onClick={() => setInkColor(hex)}
                  />
                ))}
              </div>
            </div>

            <div
              className="row-between"
              style={{
                marginTop: 16,
                paddingTop: 12,
                borderTop: '0.5px solid rgba(255,255,255,0.14)',
              }}
            >
              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={autoPopupEnabled}
                  onChange={(e) => onToggleAutoPopup(e.target.checked)}
                />
                <span>导入后自动弹出（可在设置开关）</span>
              </label>

              <div className="row">
                <button type="button" className="lg-pill" onClick={onDismiss}>
                  稍后再写
                </button>
                <button type="button" className="btn-primary" onClick={() => void handleSave()}>
                  镌刻到背面
                </button>
              </div>
            </div>
          </>
        )}
      </SpringModal>
    </>
  );
}
