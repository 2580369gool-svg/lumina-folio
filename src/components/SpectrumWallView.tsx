import { Palette } from 'lucide-react';
import { memo, useMemo } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import {
  buildFallbackPaletteEntry,
  COLOR_FAMILY_OPTIONS,
  sortPhotosBySpectrum,
  type ColorFamily,
  type PhotoPaletteEntry,
} from '../media/palette-extractor';
import { useBackHandler } from '../state/back-stack';
import type { HeroOriginRect } from '../state/viewer-gesture-machine';
import { sanitizeImportedTitle } from '../storage/library-repo';
import type { PhotoItem } from '../types/library';
import { RollingNumber } from './RollingNumber';

interface SpectrumWallViewProps {
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  palettes: Record<string, PhotoPaletteEntry>;
  selectedFamily: ColorFamily;
  onSelectFamily: (family: ColorFamily) => void;
  onSelectPhoto: (photo: PhotoItem, originRect?: HeroOriginRect) => void;
  active?: boolean;
  onBack?: () => void;
}

function extractRect(el: HTMLElement | null): HeroOriginRect | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export const SpectrumWallView = memo(function SpectrumWallView({
  photos,
  thumbUrls,
  palettes,
  selectedFamily,
  onSelectFamily,
  onSelectPhoto,
  active = true,
  onBack,
}: SpectrumWallViewProps) {
  useBackHandler(Boolean(active && onBack), () => onBack?.());
  const familyCounts = useMemo(() => {
    const counts: Record<ColorFamily, number> = {
      all: photos.length,
      red: 0,
      orange: 0,
      green: 0,
      blue: 0,
      purple: 0,
      mono: 0,
    };
    for (const p of photos) {
      const entry = palettes[p.id] ?? buildFallbackPaletteEntry(p);
      counts[entry.family] += 1;
    }
    return counts;
  }, [photos, palettes]);

  const sortedPhotos = useMemo(
    () => sortPhotosBySpectrum(photos, palettes, selectedFamily),
    [photos, palettes, selectedFamily]
  );

  return (
    <section className="spectrum-shell">
      <div className="spectrum-head">
        <div className="row" style={{ gap: 6 }}>
          <Palette size={16} color="var(--accent-gold)" />
          <h2 className="spectrum-title">光影色谱</h2>
          <span className="spectrum-count">
            <RollingNumber value={sortedPhotos.length} /> 幅
          </span>
        </div>
        <span className="spectrum-sub">按主色相连续编排的私人彩虹墙</span>
      </div>

      {/* Lightweight Color Family Filter Chips */}
      <div className="chip-row hide-scrollbar" role="tablist" aria-label="光影色谱色系筛选">
        {COLOR_FAMILY_OPTIONS.map((opt) => {
          const active = selectedFamily === opt.key;
          const count = familyCounts[opt.key];
          return (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`lg-pill chip-stable ${active ? 'active' : ''}`}
              onClick={() => {
                void triggerLightHaptic();
                onSelectFamily(opt.key);
                if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
                  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
                }
              }}
            >
              <span className="spectrum-chip-dot" style={{ background: opt.dot }} />
              <span>
                {opt.label}
                {opt.key !== 'all' && count > 0 ? ` (${count})` : ''}
              </span>
            </button>
          );
        })}
      </div>

      {sortedPhotos.length === 0 ? (
        <div className="empty-state lg-surface">
          <Palette size={34} color="var(--accent-gold)" />
          <h2>当前色系下暂无作品</h2>
          <p>切换上方色系胶囊，或继续入馆新的光影作品，色谱墙会自动按色相重新编排。</p>
        </div>
      ) : (
        <div className="spectrum-grid">
          {sortedPhotos.map((photo, idx) => {
            const url = thumbUrls[photo.id];
            return (
              <div
                key={photo.id}
                data-photo-card-id={photo.id}
                className="spectrum-cell"
                onClick={(e) => {
                  void triggerLightHaptic();
                  onSelectPhoto(photo, extractRect(e.currentTarget));
                }}
              >
                {url && (
                  <img
                    src={url}
                    alt={sanitizeImportedTitle(photo.backNote.title, photo.fileName) || photo.collectionNumber}
                    loading={idx < 18 ? 'eager' : 'lazy'}
                    decoding="async"
                    draggable={false}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});
