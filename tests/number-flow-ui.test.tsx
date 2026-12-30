import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import {
  parseFocalRolling,
  parseShutterRolling,
  RollingNumber,
  splitSpeedForRolling,
} from '../src/components/RollingNumber';
import { resetScrollLockForTests } from '../src/state/scroll-lock';
import type { PhotoItem } from '../src/types/library';

afterEach(() => {
  cleanup();
  resetScrollLockForTests();
});

function makePhoto(id: string, focal: number, fNumber: number, exposureTime: string, iso: number): PhotoItem {
  return {
    id,
    collectionNumber: `NO.${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 4 * 1024 * 1024,
    width: 3000,
    height: 4000,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1700000000000,
    exif: {
      model: 'OPPO Find X9 Pro',
      focalLengthEquivalent: focal,
      fNumber,
      exposureTime,
      iso,
    },
    palette: ['#f59e0b', '#38bdf8', '#0f172a'],
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    isLivePhoto: false,
    framingMode: 'borderless',
    backNote: {
      title: `作品 ${id}`,
      content: '',
      locationText: '',
      fontFamily: 'serif-cn',
      fontSize: 'md',
      textAlign: 'left',
      bold: false,
      italic: false,
      inkColor: '#FDE68A',
      showPostmark: true,
    },
  };
}

describe('NumberFlow RollingNumber & Photography EXIF Dial Parsers', () => {
  it('parses fractional and decimal shutter speeds cleanly while ignoring non-numeric labels', () => {
    expect(parseShutterRolling('1/125s')).toEqual({
      value: 125,
      prefix: '1/',
      suffix: 's',
      maxFractionDigits: 0,
    });
    expect(parseShutterRolling('1/4000')).toEqual({
      value: 4000,
      prefix: '1/',
      suffix: '',
      maxFractionDigits: 0,
    });
    expect(parseShutterRolling('0.5s')).toEqual({
      value: 0.5,
      prefix: '',
      suffix: 's',
      maxFractionDigits: 1,
    });
    expect(parseShutterRolling('2s')).toEqual({
      value: 2,
      prefix: '',
      suffix: 's',
      maxFractionDigits: 0,
    });
    expect(parseShutterRolling('BULB')).toBeNull();
  });

  it('parses focal labels and download speed units accurately', () => {
    expect(parseFocalRolling('23mm')).toEqual({ value: 23, suffix: 'mm' });
    expect(parseFocalRolling('85.5mm')).toEqual({ value: 85.5, suffix: 'mm' });
    expect(parseFocalRolling('wide')).toBeNull();

    expect(splitSpeedForRolling(650 * 1024)).toEqual({
      value: 650,
      unit: 'KB/s',
      fractionDigits: 0,
    });
    expect(splitSpeedForRolling(2.4 * 1024 * 1024)).toEqual({
      value: 2.4,
      unit: 'MB/s',
      fractionDigits: 1,
    });
    expect(splitSpeedForRolling(0)).toBeNull();
  });

  it('renders RollingNumber without grouping commas for ISO and updates EXIF dial smoothly on photo switch', () => {
    const { container: c1 } = render(<RollingNumber value={3200} prefix="ISO " />);
    expect(c1.textContent).toBe('ISO 3200');

    const photos = [
      makePhoto('001', 23, 1.8, '1/125s', 100),
      makePhoto('002', 70, 2.8, '1/1000s', 1600),
    ];

    const { rerender } = render(
      <ImmersiveViewer
        photos={photos}
        currentIndex={0}
        thumbUrls={{ '001': 'blob:1', '002': 'blob:2' }}
        albums={[]}
        onChangeIndex={() => undefined}
        onClose={() => undefined}
        onLoadOriginalUrl={async () => 'blob:orig'}
        onLoadLiveVideoUrl={async () => ''}
        onUpdateMeta={async () => undefined}
        onUpdateNote={async () => undefined}
        onDeletePhoto={async () => undefined}
      />
    );

    expect(screen.getByText('23mm')).toBeTruthy();
    expect(screen.getByText('f/1.8')).toBeTruthy();
    expect(screen.getByText('1/125s')).toBeTruthy();
    expect(screen.getByText('ISO 100')).toBeTruthy();

    rerender(
      <ImmersiveViewer
        photos={photos}
        currentIndex={1}
        thumbUrls={{ '001': 'blob:1', '002': 'blob:2' }}
        albums={[]}
        onChangeIndex={() => undefined}
        onClose={() => undefined}
        onLoadOriginalUrl={async () => 'blob:orig'}
        onLoadLiveVideoUrl={async () => ''}
        onUpdateMeta={async () => undefined}
        onUpdateNote={async () => undefined}
        onDeletePhoto={async () => undefined}
      />
    );

    expect(screen.getByText('70mm')).toBeTruthy();
    expect(screen.getByText('f/2.8')).toBeTruthy();
    expect(screen.getByText('1/1000s')).toBeTruthy();
    expect(screen.getByText('ISO 1600')).toBeTruthy();
  });
});
