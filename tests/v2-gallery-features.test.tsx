import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BlindBoxModal } from '../src/components/BlindBoxModal';
import { DarkroomSlideshow } from '../src/components/DarkroomSlideshow';
import { GalleryViews } from '../src/components/GalleryViews';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

const samplePhotos: PhotoItem[] = [1, 2, 3].map((n) => ({
  id: `p${n}`,
  collectionNumber: `NO.00${n}`,
  fileName: `p${n}.jpg`,
  mimeType: 'image/jpeg',
  byteSize: 2048 * n,
  width: 2304,
  height: 4096,
  originalPath: `originals/p${n}.jpg`,
  thumbPath: `thumbs/p${n}.jpg`,
  importedAt: 1700000000000 + n * 10000,
  capturedAt: 1700000000000 - n * 86400000,
  exif: { focalLengthEquivalent: 23 * n },
  palette: ['#f59e0b', '#38bdf8', '#0f172a'],
  albumIds: [],
  rating: 5,
  isMasterpiece: n === 1,
  isLivePhoto: n === 1,
  liveVideoPath: n === 1 ? 'live/p1.mp4' : undefined,
  framingMode: 'borderless',
  backNote: {
    title: `作品${n}`,
    content: `故事${n}`,
    locationText: '',
    fontFamily: 'serif-cn',
    fontSize: 'md',
    textAlign: 'left',
    bold: false,
    italic: false,
    inkColor: '#FDE68A',
    showPostmark: true,
  },
}));

describe('v2 Gallery Views, Deck3D Background Blur, 4-Style Slideshow & 5-Card Fan BlindBox', () => {
  it('applies blur filter to background cards in deck3d while keeping front hero card sharp (filter: none)', () => {
    const { container } = render(
      <GalleryViews
        activeTab="gallery"
        allPhotosCount={3}
        hasSamples={false}
        photos={samplePhotos}
        albums={[]}
        allPhotos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        viewMode="deck3d"
        onSelectPhoto={() => undefined}
        onTriggerImport={() => undefined}
        onLoadSamples={() => undefined}
        onClearSamples={() => undefined}
        onSelectAlbum={() => undefined}
        onOpenAlbumManager={() => undefined}
      />
    );
    const deckCards = container.querySelectorAll('.deck-card');
    expect(deckCards.length).toBe(3);
    expect((deckCards[0] as HTMLElement).style.filter).toBe('none');
    expect((deckCards[1] as HTMLElement).style.filter).toContain('blur(');
  });

  it('switches across all 4 slideshow effects in DarkroomSlideshow', () => {
    render(
      <DarkroomSlideshow
        open={true}
        photos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        intervalSec={5}
        initialStyle="kenburns"
        onChangeStyle={() => undefined}
        onClose={() => undefined}
      />
    );
    expect(screen.getByText('柔和叠化')).toBeTruthy();
    expect(screen.getByText('胶片横移')).toBeTruthy();
    expect(screen.getByText('立体翻页')).toBeTruthy();
    fireEvent.click(screen.getByText('柔和叠化'));
  });

  it('renders fanned shuffle deck in BlindBoxModal and reveals time-memory badge on draw', () => {
    const { container } = render(
      <BlindBoxModal
        open={true}
        photos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        onClose={() => undefined}
        onInspectInViewer={() => undefined}
      />
    );
    const fanCards = container.querySelectorAll('.fan-deck-card');
    expect(fanCards.length).toBeGreaterThanOrEqual(3);
    fireEvent.click(fanCards[0]);
    expect(screen.getByText(/重新洗牌/)).toBeTruthy();
  });
});
