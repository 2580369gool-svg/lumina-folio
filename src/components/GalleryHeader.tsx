import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Film,
  FolderHeart,
  Grid3X3,
  Layers,
  LayoutGrid,
  Moon,
  Play,
  Radio,
  Sparkles,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { memo, useState } from 'react';
import { m } from 'motion/react';
import { triggerLightHaptic } from '../media/haptics';
import { SPRING_CAPSULE, SpringSheet } from '../motion/spring';
import { RollingNumber } from './RollingNumber';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type {
  Album,
  AppSettings,
  GalleryFilter,
  GalleryViewMode,
  PhotoSortBy,
} from '../types/library';

export type TopTab = 'gallery' | 'albums';

const SORT_LABELS: Record<PhotoSortBy, string> = {
  importedDesc: '入馆：最新',
  importedAsc: '入馆：最早',
  capturedDesc: '拍摄：最新',
  capturedAsc: '拍摄：最早',
  ratingDesc: '高星代表作',
  sizeDesc: '原图体积大',
  focalAsc: '焦段广→长',
};

interface GalleryHeaderProps {
  settings: AppSettings;
  effectiveTheme?: 'dark' | 'light';
  chromeHidden?: boolean;
  photoCount: number;
  activeTab: TopTab;
  onTabChange: (tab: TopTab) => void;
  viewMode: GalleryViewMode;
  onViewModeChange: (mode: GalleryViewMode) => void;
  filter: GalleryFilter;
  onFilterChange: (next: GalleryFilter) => void;
  facets: {
    focalLengths: string[];
    cameras: string[];
    masterpieceCount: number;
    liveCount?: number;
    locatedCount?: number;
  };
  albums: Album[];
  curatingAlbum?: boolean;
  canCurateAlbum?: boolean;
  onToggleCurateAlbum?: () => void;
  onStartSlideshow: () => void;
  onOpenAlbumManager: () => void;
  onToggleTheme?: () => void;
}

export const GalleryHeader = memo(function GalleryHeader({
  settings,
  effectiveTheme = 'dark',
  chromeHidden = false,
  photoCount,
  activeTab,
  onTabChange,
  viewMode,
  onViewModeChange,
  filter,
  onFilterChange,
  facets,
  albums,
  curatingAlbum = false,
  canCurateAlbum = false,
  onToggleCurateAlbum,
  onStartSlideshow,
  onOpenAlbumManager,
  onToggleTheme,
}: GalleryHeaderProps) {
  const activeAlbum = albums.find((a) => a.id === filter.albumId);
  const currentSort: PhotoSortBy = filter.sortBy ?? settings.defaultSortBy ?? 'importedDesc';
  const [sortSheetOpen, setSortSheetOpen] = useState(false);

  useBackHandler(sortSheetOpen, () => setSortSheetOpen(false));
  useScrollLock(sortSheetOpen);

  const hasAnyFilter = Boolean(
    filter.albumId ||
      filter.focalLength ||
      filter.cameraModel ||
      filter.onlyMasterpiece ||
      filter.onlyLive ||
      filter.minRating
  );

  return (
    <>
    <header className={`gallery-header ${chromeHidden ? 'is-chrome-hidden' : ''}`}>
      {/* Row 1: Brand Title + Quick Theme Switch + Darkroom Slideshow */}
      <div className="header-brand-row">
        <div style={{ minWidth: 0 }}>
          <div className="gallery-eyebrow">{settings.gallerySubtitle || 'PRIVATE DARKROOM'}</div>
          <h1 className="gallery-title">{settings.galleryTitle || '流光影集'}</h1>
        </div>

        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
          {onToggleTheme && (
            <button
              type="button"
              aria-label="切换深浅主题"
              title={effectiveTheme === 'light' ? '切换为暗夜黑曜' : '切换为晨雾冰晶'}
              className="lg-pill lg-surface icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={() => {
                void triggerLightHaptic();
                onToggleTheme();
              }}
            >
              <span key={effectiveTheme} className="theme-icon-breathe">
                {effectiveTheme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
              </span>
            </button>
          )}

          {photoCount > 0 && (
            <button
              type="button"
              className="lg-pill lg-surface"
              title="暗房放映厅"
              onClick={() => {
                void triggerLightHaptic();
                onStartSlideshow();
              }}
            >
              <Play size={13} />
              <span>放映</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Photographer Byline + 3-View Switcher */}
      <div className="header-toolbar-row">
        <div className="gallery-byline">
          <span>{settings.photographerName || '私人摄影馆藏'}</span>
          <span className="dot" />
          <span>
            <RollingNumber value={photoCount} /> 幅原图馆藏
          </span>
        </div>

        <div className="view-switch lg-surface" role="group" aria-label="展厅视图切换">
          {(
            [
              ['masonry', '原比例瀑布流', <LayoutGrid size={15} />],
              ['deck3d', '3D 堆叠画册流', <Layers size={15} />],
              ['contactSheet', '暗房接触底片表', <Grid3X3 size={15} />],
            ] as const
          ).map(([mode, title, icon]) => {
            const isActive = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                className={isActive ? 'active' : ''}
                title={title}
                onClick={() => {
                  void triggerLightHaptic();
                  onViewModeChange(mode);
                }}
              >
                {isActive && (
                  <m.span
                    layoutId="header-view-mode-pill"
                    className="view-switch-active-pill"
                    aria-hidden="true"
                    transition={SPRING_CAPSULE}
                  />
                )}
                <span className="pill-content">{icon}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Top 2-Tab Segmented Liquid Glass Capsule */}
      <div className="segmented lg-surface">
        <button
          type="button"
          className={`lg-pill ${activeTab === 'gallery' ? 'active' : ''}`}
          onClick={() => {
            void triggerLightHaptic();
            onTabChange('gallery');
          }}
        >
          {activeTab === 'gallery' && (
            <m.span
              layoutId="header-top-tab-pill"
              className="segmented-active-pill"
              aria-hidden="true"
              transition={SPRING_CAPSULE}
            />
          )}
          <span className="pill-content">
            <Sparkles size={12} />
            <span>精选展厅</span>
          </span>
        </button>
        <button
          type="button"
          className={`lg-pill ${activeTab === 'albums' ? 'active' : ''}`}
          onClick={() => {
            void triggerLightHaptic();
            onTabChange('albums');
          }}
        >
          {activeTab === 'albums' && (
            <m.span
              layoutId="header-top-tab-pill"
              className="segmented-active-pill"
              aria-hidden="true"
              transition={SPRING_CAPSULE}
            />
          )}
          <span className="pill-content">
            <FolderHeart size={12} />
            <span>
              影集
              {albums.length > 0 && (
                <>
                  (<RollingNumber value={albums.length} />)
                </>
              )}
            </span>
          </span>
        </button>
      </div>

      {/* Active Album Banner */}
      {activeAlbum && (
        <div className="row-between lg-surface" style={{ padding: '8px 12px', borderRadius: 16 }}>
          <div style={{ fontSize: '0.78rem', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <span style={{ color: 'var(--text-muted)' }}>专题：</span>
            <strong style={{ color: 'var(--accent-gold)' }}>{activeAlbum.name}</strong>
          </div>
          <div className="row" style={{ flexShrink: 0, gap: 5 }}>
            {canCurateAlbum && onToggleCurateAlbum && (
              <button
                type="button"
                className={`lg-pill ${curatingAlbum ? 'lg-pill-gold' : ''}`}
                style={{ padding: '4px 9px', fontSize: '0.71rem' }}
                onClick={() => {
                  void triggerLightHaptic();
                  onToggleCurateAlbum();
                }}
              >
                <ArrowUpDown size={11} /> {curatingAlbum ? '完成排序' : '排序'}
              </button>
            )}
            <button type="button" className="lg-pill" style={{ padding: '4px 9px', fontSize: '0.71rem' }} onClick={onOpenAlbumManager}>
              管理影集
            </button>
            <button
              type="button"
              className="lg-pill"
              style={{ padding: '4px 9px', fontSize: '0.71rem' }}
              onClick={() => onFilterChange({ ...filter, albumId: undefined })}
            >
              <X size={12} /> 全部
            </button>
          </div>
        </div>
      )}

      {/* Sort Selector + EXIF Quick-Filter Chips */}
      {activeTab !== 'albums' && photoCount > 0 && (
        <div className="chip-row hide-scrollbar">
          {/* 7-Way Liquid Glass Sort Pill (No Native <select>) */}
          <button
            type="button"
            aria-label="照片排序方式"
            aria-haspopup="dialog"
            aria-expanded={sortSheetOpen}
            className={`lg-pill lg-surface ${sortSheetOpen ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
            onClick={() => {
              void triggerLightHaptic();
              setSortSheetOpen(true);
            }}
          >
            <ArrowUpDown size={11} color="var(--accent-gold)" />
            <span>{SORT_LABELS[currentSort]}</span>
            <ChevronDown size={11} style={{ opacity: 0.72 }} />
          </button>

          <button
            type="button"
            className={`lg-pill chip-stable ${filter.onlyMasterpiece ? 'active' : ''}`}
            onClick={() =>
              onFilterChange({ ...filter, onlyMasterpiece: filter.onlyMasterpiece ? undefined : true })
            }
          >
            <Star size={12} fill={filter.onlyMasterpiece ? '#fde68a' : 'none'} color="#f59e0b" />
            <span>代表作{facets.masterpieceCount > 0 ? ` (${facets.masterpieceCount})` : ''}</span>
          </button>

          {(facets.liveCount ?? 0) > 0 && (
            <button
              type="button"
              className={`lg-pill chip-stable ${filter.onlyLive ? 'active' : ''}`}
              onClick={() => onFilterChange({ ...filter, onlyLive: filter.onlyLive ? undefined : true })}
            >
              <Radio size={11} color="#f59e0b" />
              <span>实况 ({facets.liveCount})</span>
            </button>
          )}

          {facets.focalLengths.length > 0 && <span className="chip-label">焦段</span>}
          {facets.focalLengths.map((fl) => (
            <button
              key={fl}
              type="button"
              className={`lg-pill chip-stable ${filter.focalLength === fl ? 'active' : ''}`}
              onClick={() =>
                onFilterChange({ ...filter, focalLength: filter.focalLength === fl ? undefined : fl })
              }
            >
              <Film size={11} />
              <span>{fl}</span>
            </button>
          ))}

          {hasAnyFilter && (
            <button
              type="button"
              className="lg-pill lg-pill-gold"
              onClick={() => onFilterChange({ sortBy: filter.sortBy })}
            >
              <X size={12} /> 重置
            </button>
          )}
        </div>
      )}
    </header>

    <SpringSheet
      open={sortSheetOpen}
      onClose={() => setSortSheetOpen(false)}
      ariaLabel="选择照片排序方式"
      header={
        <div className="sheet-title">
          <span className="row" style={{ gap: 6 }}>
            <ArrowUpDown size={15} color="var(--accent-gold)" />
            <span>作品排序方式</span>
          </span>
          <button
            type="button"
            aria-label="关闭排序菜单"
            className="lg-pill icon-btn"
            onClick={() => setSortSheetOpen(false)}
          >
            <X size={16} />
          </button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {(Object.keys(SORT_LABELS) as PhotoSortBy[]).map((key) => {
          const selected = currentSort === key;
          return (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={selected}
              className={`lg-pill ${selected ? 'lg-pill-gold' : 'lg-surface'}`}
              style={{
                width: '100%',
                justifyContent: 'space-between',
                padding: '11px 14px',
                borderRadius: 14,
                fontSize: '0.84rem',
              }}
              onClick={() => {
                void triggerLightHaptic();
                onFilterChange({ ...filter, sortBy: key });
                setSortSheetOpen(false);
              }}
            >
              <span>{SORT_LABELS[key]}</span>
              {selected && <Check size={15} />}
            </button>
          );
        })}
      </div>
    </SpringSheet>
    </>
  );
});
