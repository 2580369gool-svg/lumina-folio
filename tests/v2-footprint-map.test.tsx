import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clusterFootprintPhotos, FootprintMapView } from '../src/components/FootprintMapView';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

const makeGpsPhoto = (id: string, lat?: number, lng?: number): PhotoItem =>
  ({
    id,
    collectionNumber: `NO.00${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 1024,
    width: 1200,
    height: 900,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1,
    exif: lat !== undefined && lng !== undefined ? { latitude: lat, longitude: lng } : {},
    palette: ['#f59e0b', '#38bdf8', '#0f172a'],
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: `Photo ${id}`,
      content: '',
      locationText: '成都',
      fontFamily: 'serif-cn',
      fontSize: 'md',
      textAlign: 'left',
      bold: false,
      italic: false,
      inkColor: '#FDE68A',
      showPostmark: true,
    },
  }) as PhotoItem;

describe('v2 Footprint Map (AutoNavi Street Tiles + Manual Tagging)', () => {
  it('clusters nearby GPS photos accurately, hides removed map modes, and supports quick-city tagging', () => {
    const p1 = makeGpsPhoto('1', 30.6586, 104.0648);
    const p2 = makeGpsPhoto('2', 30.6591, 104.0652);
    const p3 = makeGpsPhoto('3', 39.9042, 116.4074);
    const pNoGps = makeGpsPhoto('4');

    const clusters = clusterFootprintPhotos([p1, p2, p3, pNoGps], 0.02);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].photos.length + clusters[1].photos.length).toBe(3);

    const onAssignLocation = vi.fn(async () => undefined);
    render(
      <FootprintMapView
        photos={[p1, p2, p3, pNoGps]}
        thumbUrls={{ '1': 'blob:1', '2': 'blob:2', '3': 'blob:3', '4': 'blob:4' }}
        effectiveTheme="dark"
        forceOfflineFallback={true}
        pickingForPhoto={pNoGps}
        onCancelPicking={() => undefined}
        onAssignManualLocation={onAssignLocation}
        onSelectPhoto={() => undefined}
      />
    );

    expect(screen.getByText(/3 幅已定位/)).toBeTruthy();
    expect(screen.getByText(/正在为 NO.004 标注拍摄足迹/)).toBeTruthy();
    expect(screen.queryByText('极简底图')).toBeNull();
    expect(screen.queryByText('离线底图')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '成都' }));
    expect(onAssignLocation).toHaveBeenCalledWith('4', {
      latitude: 30.6586,
      longitude: 104.0648,
      label: '成都',
    });
  });
});
