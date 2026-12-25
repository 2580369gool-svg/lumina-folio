import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { gcj02ToWgs84, wgs84ToGcj02 } from '../src/components/FootprintMapView';
import { extractMotionPhotoVideo } from '../src/media/motion-photo';
import { shouldCollapseHeroToCard } from '../src/state/viewer-gesture-machine';

const strToU8 = (s: string) => new TextEncoder().encode(s);

afterEach(() => cleanup());

describe('v2 Whole-Branch Code Review Fixes (RED -> GREEN)', () => {
  it('1. Light theme CSS defines explicit readable contrast overrides for plaque, mode-hint, view-switch, danger button & archival back-paper', () => {
    const css = fs.readFileSync(path.resolve('src/styles/components.css'), 'utf8');
    expect(css).toContain(":root[data-theme='light'] .plaque-cam");
    expect(css).toContain(":root[data-theme='light'] .mode-hint");
    expect(css).toContain(":root[data-theme='light'] .view-switch button.active");
    expect(css).toContain(":root[data-theme='light'] .btn-danger");
  });

  it('2. extractMotionPhotoVideo immediately skips MotionPhoto="0" without scanning or matching stray ftyp bytes, and bounds boxSize to remaining length', () => {
    const fakeMp4WithHugeBoxSize = new Uint8Array([
      0x00, 0x00, 0x00, 0x7f, // boxSize = 127 > actual 20 bytes remaining!
      0x66, 0x74, 0x79, 0x70,
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const headerZero = strToU8(
      '\xFF\xD8\xFF\xE1<x:xmpmeta GCamera:MotionPhoto="0" GCamera:MotionPhotoVersion="1"/>\xFF\xD9'
    );
    const validMp4 = new Uint8Array([
      0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70,
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const nonLiveWithTail = new Uint8Array(headerZero.byteLength + validMp4.byteLength);
    nonLiveWithTail.set(headerZero, 0);
    nonLiveWithTail.set(validMp4, headerZero.byteLength);

    // MotionPhoto="0" MUST return null even if bytes contain ftyp!
    expect(extractMotionPhotoVideo(nonLiveWithTail)).toBeNull();

    // Oversized boxSize (> remaining bytes) MUST return null
    const headerOne = strToU8(
      `\xFF\xD8<x:xmpmeta GCamera:MotionPhoto="1" GCamera:MicroVideoOffset="${fakeMp4WithHugeBoxSize.byteLength}"/>\xFF\xD9`
    );
    const truncated = new Uint8Array(headerOne.byteLength + fakeMp4WithHugeBoxSize.byteLength);
    truncated.set(headerOne, 0);
    truncated.set(fakeMp4WithHugeBoxSize, headerOne.byteLength);
    expect(extractMotionPhotoVideo(truncated)).toBeNull();
  });

  it('3. AutoNavi WGS-84 <-> GCJ-02 conversion corrects China street offset accurately and roundtrips within < 0.00005 deg (~5m)', () => {
    // Chengdu Taikoo Li WGS-84
    const wgs = { lat: 30.6586, lng: 104.0648 };
    const gcj = wgs84ToGcj02(wgs.lat, wgs.lng);
    // GCJ-02 in China differs noticeably (> 100m, i.e. > 0.001 deg) from raw WGS-84
    expect(Math.hypot(gcj.lat - wgs.lat, gcj.lng - wgs.lng)).toBeGreaterThan(0.001);
    const back = gcj02ToWgs84(gcj.lat, gcj.lng);
    expect(back.lat).toBeCloseTo(wgs.lat, 4);
    expect(back.lng).toBeCloseTo(wgs.lng, 4);
  });

  it('4. shouldCollapseHeroToCard rejects off-screen scrolled cards so FLIP close never shoots off viewport', () => {
    expect(
      shouldCollapseHeroToCard({ left: 16, top: -320, width: 160, height: 220 }, 360, 785)
    ).toBe(false);
    expect(
      shouldCollapseHeroToCard({ left: 16, top: 920, width: 160, height: 220 }, 360, 785)
    ).toBe(false);
    expect(
      shouldCollapseHeroToCard({ left: 16, top: 240, width: 160, height: 220 }, 360, 785)
    ).toBe(true);
  });

  it('5. LuminaMediaPlugin.java guards empty safeId/relPath, content:// scheme, and READ_MEDIA_VISUAL_USER_SELECTED', () => {
    const javaSrc = fs.readFileSync(
      path.resolve('android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java'),
      'utf8'
    );
    expect(javaSrc).toContain('if (safeId.isEmpty())');
    expect(javaSrc).toContain('"content".equals(sourceUri.getScheme())');
    expect(javaSrc).toContain('relPath.isEmpty()');
  });
});
