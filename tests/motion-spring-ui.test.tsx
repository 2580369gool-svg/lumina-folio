import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingDock } from '../src/components/FloatingDock';
import { GalleryHeader } from '../src/components/GalleryHeader';
import { ImportActionSheet } from '../src/components/PermissionGuideModal';
import { LuminaMotionRoot } from '../src/motion/spring';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

describe('Motion Spring UI: Liquid Glass Sliding Capsules & Spring Sheets', () => {
  it('moves the single dock-active-pill liquid glass capsule across FloatingDock sections', () => {
    const noop = () => undefined;
    const { container, rerender } = render(
      <LuminaMotionRoot>
        <FloatingDock
          activeSection="gallery"
          hasPhotos={true}
          onGoGallery={noop}
          onOpenViewfinder={noop}
          onOpenImportMenu={noop}
          onOpenSpectrum={noop}
          onOpenSettings={noop}
        />
      </LuminaMotionRoot>
    );

    const pills1 = container.querySelectorAll('.dock-active-pill');
    expect(pills1.length).toBe(1);
    expect(screen.getByRole('button', { name: '展厅' }).querySelector('.dock-active-pill')).toBeTruthy();

    rerender(
      <LuminaMotionRoot>
        <FloatingDock
          activeSection="spectrum"
          hasPhotos={true}
          onGoGallery={noop}
          onOpenViewfinder={noop}
          onOpenImportMenu={noop}
          onOpenSpectrum={noop}
          onOpenSettings={noop}
        />
      </LuminaMotionRoot>
    );

    const pills2 = container.querySelectorAll('.dock-active-pill');
    expect(pills2.length).toBe(1);
    expect(screen.getByRole('button', { name: '光影色谱' }).querySelector('.dock-active-pill')).toBeTruthy();
    expect(screen.getByRole('button', { name: '展厅' }).querySelector('.dock-active-pill')).toBeNull();
  });

  it('renders sliding segmented-active-pill and view-switch-active-pill in GalleryHeader', () => {
    const snap = createEmptyLibrarySnapshot();
    const onTabChange = vi.fn();
    const onViewModeChange = vi.fn();

    const { container, rerender } = render(
      <LuminaMotionRoot>
        <GalleryHeader
          settings={snap.settings}
          photoCount={5}
          activeTab="gallery"
          onTabChange={onTabChange}
          viewMode="masonry"
          onViewModeChange={onViewModeChange}
          filter={{}}
          onFilterChange={() => undefined}
          facets={{ focalLengths: ['24mm'], cameras: [], masterpieceCount: 1 }}
          albums={[]}
          onStartSlideshow={() => undefined}
          onOpenAlbumManager={() => undefined}
        />
      </LuminaMotionRoot>
    );

    expect(container.querySelectorAll('.segmented-active-pill').length).toBe(1);
    expect(container.querySelectorAll('.view-switch-active-pill').length).toBe(1);
    expect(screen.getByTitle('原比例瀑布流').querySelector('.view-switch-active-pill')).toBeTruthy();

    rerender(
      <LuminaMotionRoot>
        <GalleryHeader
          settings={snap.settings}
          photoCount={5}
          activeTab="albums"
          onTabChange={onTabChange}
          viewMode="deck3d"
          onViewModeChange={onViewModeChange}
          filter={{}}
          onFilterChange={() => undefined}
          facets={{ focalLengths: ['24mm'], cameras: [], masterpieceCount: 1 }}
          albums={[]}
          onStartSlideshow={() => undefined}
          onOpenAlbumManager={() => undefined}
        />
      </LuminaMotionRoot>
    );

    expect(container.querySelectorAll('.segmented-active-pill').length).toBe(1);
    expect(container.querySelectorAll('.view-switch-active-pill').length).toBe(1);
    expect(screen.getByTitle('3D 堆叠画册流').querySelector('.view-switch-active-pill')).toBeTruthy();
  });

  it('mounts ImportActionSheet inside SpringSheet with grabber drag handle and closes cleanly', () => {
    const onClose = vi.fn();
    const { container } = render(
      <LuminaMotionRoot>
        <ImportActionSheet
          open={true}
          onClose={onClose}
          onPickAlbum={() => undefined}
          onTakePhoto={() => undefined}
        />
      </LuminaMotionRoot>
    );

    expect(screen.getByRole('dialog', { name: '选择入馆方式' })).toBeTruthy();
    expect(container.querySelector('.sheet-drag-handle')).toBeTruthy();
    expect(container.querySelector('.sheet-grabber')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '关闭入馆菜单' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
