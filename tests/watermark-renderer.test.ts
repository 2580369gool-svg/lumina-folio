import { describe, expect, it } from 'vitest';
import { buildWatermarkCaption, computeWatermarkedCanvasSize } from '../src/media/watermark-renderer';
import type { WatermarkPreset } from '../src/types/library';

describe('Non-destructive Watermark Renderer geometry & copy', () => {
  it('keeps 100% full original resolution and appends bottom border height for master-bar template including portrait orientation 6', () => {
    const preset: WatermarkPreset = {
      id: 'p1',
      name: '大师白边',
      templateId: 'master-bar',
      customSignature: 'SHOT BY TAOZHE',
      showCameraModel: true,
      showExifParams: true,
      showDate: true,
      barTheme: 'light',
      position: 'bottom-center',
      opacity: 1,
      fontScale: 1,
      enabledInViewer: true,
    };
    const layout = computeWatermarkedCanvasSize(8192, 6144, preset, 6);
    expect(layout.photoDrawRect.w).toBe(6144);
    expect(layout.photoDrawRect.h).toBe(8192);
    expect(layout.canvasWidth).toBe(6144);
    expect(layout.canvasHeight).toBeGreaterThan(8192);
  });

  it('omits missing EXIF tokens cleanly without rendering undefined', () => {
    const preset: WatermarkPreset = {
      id: 'p2',
      name: '液态角标',
      templateId: 'liquid-badge',
      customSignature: 'LUMINA',
      showCameraModel: true,
      showExifParams: true,
      showDate: false,
      barTheme: 'glass',
      position: 'bottom-right',
      opacity: 0.9,
      fontScale: 1,
      enabledInViewer: false,
    };
    const caption = buildWatermarkCaption({ focalLengthEquivalent: 35, fNumber: 2.8 }, preset);
    expect(caption.primaryLine).toBe('LUMINA');
    expect(caption.exifLine).toBe('35mm · f/2.8');
    expect(caption.exifLine).not.toContain('undefined');
  });
});
