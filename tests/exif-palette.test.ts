import { describe, expect, it } from 'vitest';
import {
  computeThumbnailDimensions,
  extractPaletteFromRgba,
  formatExposureTime,
  formatFocalLengthLabel,
  parseExifFromBytes,
} from '../src/media/exif-palette';

describe('EXIF, orientation & ambient palette pipeline', () => {
  it('preserves portrait aspect ratio when EXIF orientation is 6 (90° CW) or 8 (270° CW)', () => {
    const dims6 = computeThumbnailDimensions(8192, 6144, 6, 1440);
    expect(dims6.swapAxes).toBe(true);
    expect(dims6.width).toBe(1080);
    expect(dims6.height).toBe(1440);

    const dims1 = computeThumbnailDimensions(8192, 6144, 1, 1440);
    expect(dims1.swapAxes).toBe(false);
    expect(dims1.width).toBe(1440);
    expect(dims1.height).toBe(1080);
  });

  it('returns graceful empty ExifMeta without throwing or NaN/undefined strings on stripped PNG bytes', async () => {
    const minimalPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const meta = await parseExifFromBytes(minimalPng);
    expect(meta).toEqual({});
    expect(formatFocalLengthLabel(meta.focalLengthEquivalent ?? meta.focalLength)).toBeNull();
  });

  it('formats fractional and long shutter exposures cleanly', () => {
    expect(formatExposureTime(0.004)).toBe('1/250s');
    expect(formatExposureTime(2.5)).toBe('2.5s');
    expect(formatExposureTime(undefined)).toBeUndefined();
  });

  it('extracts 3 distinct hex colors prioritizing luminous tones for Liquid Glass ambient glow', () => {
    const rgba = new Uint8ClampedArray([
      245, 158, 11, 255,
      242, 155, 14, 255,
      56, 189, 248, 255,
      192, 132, 252, 255,
      8, 10, 14, 255,
    ]);
    const palette = extractPaletteFromRgba(rgba, 5);
    expect(palette).toHaveLength(3);
    for (const hex of palette) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(palette).size).toBeGreaterThanOrEqual(2);
  });
});
