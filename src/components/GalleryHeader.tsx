import { Camera, Film, FolderHeart, Grid3X3, Layers, LayoutGrid, Play, Sparkles, Star, X } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';
import type { Album, AppSettings, GalleryFilter, GalleryViewMode } from '../types/library';

export type TopTab = 'gallery' | 'albums' | 'facets';

interface GalleryHeaderProps {
  settings: AppSettings;
  photoCount: number;
  activeTab: TopTab;
  onTabChange: (tab: TopTab) => void;
  viewMode: GalleryViewMode;
  onViewModeChange: (mode: GalleryViewMode) => void;
  filter: GalleryFilter;
  onFilterChange: (next: GalleryFilter) => void;
  facets: { focalLengths: string[]; cameras: string[]; masterpieceCount: number };
  albums: Album[];
  onStartSlideshow: () => void;
  onOpenAlbumManager: () => void;
}

export function GalleryHeader({
  settings,
  photoCount,
  activeTab,
  onTabChange,
  viewMode,
  onViewModeChange,
  filter,
  onFilterChange,
  facets,
  albums,
  onStartSlideshow,
  onOpenAlbumManager,
}: GalleryHeaderProps) {
  const activeAlbum = albums.find((a) => a.id === filter.albumId);
  const hasAnyFilter = Boolean(
    filter.albumId || filter.focalLength || filter.cameraModel || filter.onlyMasterpiece || filter.minRating
  );

  return (
    <header className="gallery-header">
      {/* Row 1: Pure Brand Title + Darkroom Slideshow Trigger (Never wraps on 360dp) */}
      <div className="header-brand-row">
        <div style={{ minWidth: 0 }}>
          <div className="gallery-eyebrow">{settings.gallerySubtitle || 'PRIVATE DARKROOM'}</div>
          <h1 className="gallery-title">{settings.galleryTitle || '流光影集'}</h1>
        </div>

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

      {/* Row 2: Photographer Byline + 3-View Switcher */}
      <div className="header-toolbar-row">
        <div className="gallery-byline">
          <span>{settings.photographerName || '私人摄影馆藏'}</span>
          <span className="dot" />
          <span>{photoCount} 幅原图馆藏</span>
        </div>

        <div className="view-switch lg-surface" role="group" aria-label="展厅视图切换">
          <button
            type="button"
            className={viewMode === 'masonry' ? 'active' : ''}
            title="原比例瀑布流"
            onClick={() => {
              void triggerLightHaptic();
              onViewModeChange('masonry');
            }}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            className={viewMode === 'deck3d' ? 'active' : ''}
            title="3D 堆叠画册流"
            onClick={() => {
              void triggerLightHaptic();
              onViewModeChange('deck3d');
            }}
          >
            <Layers size={15} />
          </button>
          <button
            type="button"
            className={viewMode === 'contactSheet' ? 'active' : ''}
            title="暗房接触底片表"
            onClick={() => {
              void triggerLightHaptic();
              onViewModeChange('contactSheet');
            }}
          >
            <Grid3X3 size={15} />
          </button>
        </div>
      </div>

      {/* Top Segmented Liquid Glass Capsule */}
      <div className="segmented lg-surface">
        <button
          type="button"
          className={`lg-pill ${activeTab === 'gallery' ? 'active' : ''}`}
          onClick={() => {
            void triggerLightHaptic();
            onTabChange('gallery');
          }}
        >
          <Sparkles size={13} />
          <span>精选展厅</span>
        </button>
        <button
          type="button"
          className={`lg-pill ${activeTab === 'albums' ? 'active' : ''}`}
          onClick={() => {
            void triggerLightHaptic();
            onTabChange('albums');
          }}
        >
          <FolderHeart size={13} />
          <span>专题影集{albums.length > 0 ? ` (${albums.length})` : ''}</span>
        </button>
        <button
          type="button"
          className={`lg-pill ${activeTab === 'facets' ? 'active' : ''}`}
          onClick={() => {
            void triggerLightHaptic();
            onTabChange('facets');
          }}
        >
          <Camera size={13} />
          <span>器材快筛</span>
        </button>
      </div>

      {/* Active Album Banner */}
      {activeAlbum && (
        <div className="row-between lg-surface" style={{ padding: '8px 12px', borderRadius: 16 }}>
          <div style={{ fontSize: '0.78rem', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <span style={{ color: 'var(--text-muted)' }}>专题：</span>
            <strong style={{ color: 'var(--accent-gold)' }}>{activeAlbum.name}</strong>
          </div>
          <div className="row" style={{ flexShrink: 0 }}>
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

      {/* EXIF Quick-Filter Chips */}
      {(activeTab === 'facets' || hasAnyFilter || facets.focalLengths.length > 0) && photoCount > 0 && (
        <div className="chip-row hide-scrollbar">
          {hasAnyFilter && (
            <button
              type="button"
              className="lg-pill lg-pill-gold"
              onClick={() => onFilterChange({})}
            >
              <X size={12} /> 重置
            </button>
          )}

          <button
            type="button"
            className={`lg-pill ${filter.onlyMasterpiece ? 'active' : ''}`}
            onClick={() =>
              onFilterChange({ ...filter, onlyMasterpiece: filter.onlyMasterpiece ? undefined : true })
            }
          >
            <Star size={12} fill={filter.onlyMasterpiece ? '#fde68a' : 'none'} color="#fde68a" />
            <span>代表作{facets.masterpieceCount > 0 ? ` (${facets.masterpieceCount})` : ''}</span>
          </button>

          {facets.focalLengths.length > 0 && <span className="chip-label">焦段</span>}
          {facets.focalLengths.map((fl) => (
            <button
              key={fl}
              type="button"
              className={`lg-pill ${filter.focalLength === fl ? 'active' : ''}`}
              onClick={() =>
                onFilterChange({ ...filter, focalLength: filter.focalLength === fl ? undefined : fl })
              }
            >
              <Film size={11} />
              <span>{fl}</span>
            </button>
          ))}

          {activeTab === 'facets' && facets.cameras.length > 0 && <span className="chip-label">机身</span>}
          {activeTab === 'facets' &&
            facets.cameras.map((cam) => (
              <button
                key={cam}
                type="button"
                className={`lg-pill ${filter.cameraModel === cam ? 'active' : ''}`}
                onClick={() =>
                  onFilterChange({ ...filter, cameraModel: filter.cameraModel === cam ? undefined : cam })
                }
              >
                <Camera size={11} />
                <span>{cam}</span>
              </button>
            ))}
        </div>
      )}
    </header>
  );
}
