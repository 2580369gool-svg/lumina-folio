import exifr from 'exifr';
import type { ExifMeta } from '../types/library';

const FALLBACK_PALETTE: [string, string, string] = ['#d97706', '#0284c7', '#1e293b'];

/**
 * Long edge of the lightweight preview used for gallery lists and the 1x viewer.
 * OPPO Find X9 Pro renders a full-height portrait at 2772 physical px, so 2160 keeps
 * 1x viewing crisp while staying far lighter than 50 MP originals.
 */
export const PREVIEW_MAX_EDGE = 2160;

export function formatExposureTime(seconds?: number): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }
  if (seconds >= 1) {
    return `${Number(seconds.toFixed(1))}s`;
  }
  const denom = Math.round(1 / seconds);
  if (denom <= 1) return `${Number(seconds.toFixed(2))}s`;
  return `1/${denom}s`;
}

export function formatFocalLengthLabel(focalLengthMm?: number): string | null {
  if (typeof focalLengthMm !== 'number' || !Number.isFinite(focalLengthMm) || focalLengthMm <= 0) {
    return null;
  }
  return `${Math.round(focalLengthMm)}mm`;
}

export async function parseExifFromBytes(bytes: Uint8Array): Promise<ExifMeta> {
  try {
    if (!bytes || bytes.byteLength < 12) return {};
    const parsed = await exifr.parse(bytes, {
      tiff: true,
      exif: true,
      gps: true,
      mergeOutput: true,
    });
    if (!parsed || typeof parsed !== 'object') return {};

    const meta: ExifMeta = {};
    if (typeof parsed.Make === 'string' && parsed.Make.trim()) meta.make = parsed.Make.trim();
    if (typeof parsed.Model === 'string' && parsed.Model.trim()) meta.model = parsed.Model.trim();
    if (typeof parsed.LensModel === 'string' && parsed.LensModel.trim()) {
      meta.lensModel = parsed.LensModel.trim();
    }
    if (typeof parsed.FocalLength === 'number' && Number.isFinite(parsed.FocalLength)) {
      meta.focalLength = Number(parsed.FocalLength.toFixed(1));
    }
    const eq35 = parsed.FocalLengthIn35mmFormat ?? parsed.FocalLengthIn35mmFilm;
    if (typeof eq35 === 'number' && Number.isFinite(eq35) && eq35 > 0) {
      meta.focalLengthEquivalent = Math.round(eq35);
    }
    if (typeof parsed.FNumber === 'number' && Number.isFinite(parsed.FNumber) && parsed.FNumber > 0) {
      meta.fNumber = Number(parsed.FNumber.toFixed(1));
    }
    const expStr = formatExposureTime(parsed.ExposureTime);
    if (expStr) meta.exposureTime = expStr;

    const isoVal = parsed.ISO ?? parsed.PhotographicSensitivity;
    if (typeof isoVal === 'number' && Number.isFinite(isoVal) && isoVal > 0) {
      meta.iso = Math.round(isoVal);
    }

    const bias = parsed.ExposureBiasValue ?? parsed.ExposureCompensation;
    if (typeof bias === 'number' && Number.isFinite(bias)) {
      meta.exposureBias = Number(bias.toFixed(2));
    }
    if (parsed.MeteringMode !== undefined && parsed.MeteringMode !== null) {
      meta.meteringMode = String(parsed.MeteringMode);
    }
    if (parsed.WhiteBalance !== undefined && parsed.WhiteBalance !== null) {
      meta.whiteBalance = String(parsed.WhiteBalance);
    }
    if (parsed.Flash !== undefined && parsed.Flash !== null) {
      meta.flash = String(parsed.Flash);
    }
    if (parsed.ColorSpace !== undefined && parsed.ColorSpace !== null) {
      meta.colorSpace = parsed.ColorSpace === 1 ? 'sRGB' : parsed.ColorSpace === 65535 ? 'Display P3 / Uncalibrated' : String(parsed.ColorSpace);
    }
    if (typeof parsed.Software === 'string' && parsed.Software.trim()) {
      meta.software = parsed.Software.trim();
    }

    const dt = parsed.DateTimeOriginal ?? parsed.CreateDate ?? parsed.ModifyDate;
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      meta.capturedAt = dt.getTime();
    } else if (typeof dt === 'string') {
      const parsedTime = Date.parse(dt);
      if (!Number.isNaN(parsedTime)) meta.capturedAt = parsedTime;
    }

    if (typeof parsed.latitude === 'number' && Number.isFinite(parsed.latitude)) {
      meta.latitude = Number(parsed.latitude.toFixed(6));
    }
    if (typeof parsed.longitude === 'number' && Number.isFinite(parsed.longitude)) {
      meta.longitude = Number(parsed.longitude.toFixed(6));
    }
    if (typeof parsed.Orientation === 'number' && parsed.Orientation >= 1 && parsed.Orientation <= 8) {
      meta.orientation = parsed.Orientation;
    }

    return meta;
  } catch {
    return {};
  }
}

export function computeThumbnailDimensions(
  rawWidth: number,
  rawHeight: number,
  orientation = 1,
  maxEdge = 1440
): { width: number; height: number; swapAxes: boolean } {
  const safeW = Math.max(1, Math.round(rawWidth));
  const safeH = Math.max(1, Math.round(rawHeight));
  const swapAxes = orientation >= 5 && orientation <= 8;
  const orientedW = swapAxes ? safeH : safeW;
  const orientedH = swapAxes ? safeW : safeH;

  const longest = Math.max(orientedW, orientedH);
  if (longest <= maxEdge) {
    return { width: orientedW, height: orientedH, swapAxes };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(orientedW * ratio)),
    height: Math.max(1, Math.round(orientedH * ratio)),
    swapAxes,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, l };
}

export function extractPaletteFromRgba(
  rgba: Uint8ClampedArray,
  pixelCount: number
): [string, string, string] {
  if (!rgba || pixelCount <= 0) return [...FALLBACK_PALETTE] as [string, string, string];

  interface Bucket {
    count: number;
    weight: number;
    rSum: number;
    gSum: number;
    bSum: number;
  }

  const buckets = new Map<number, Bucket>();
  const step = Math.max(1, Math.floor(pixelCount / 1800));

  for (let idx = 0; idx < pixelCount; idx += step) {
    const base = idx * 4;
    if (base + 3 >= rgba.length) break;
    const a = rgba[base + 3];
    if (a < 128) continue;
    const r = rgba[base];
    const g = rgba[base + 1];
    const b = rgba[base + 2];
    const { h, s, l } = rgbToHsl(r, g, b);

    // De-prioritize near-pure black or blown white so Ambient Glow stays rich
    const lumPenalty = l < 0.08 || l > 0.94 ? 0.15 : 1;
    const satBoost = 0.4 + s * 1.6;
    const weight = lumPenalty * satBoost;

    const hueBin = s < 0.1 ? 12 + Math.floor(l * 3) : Math.floor(h * 12) % 12;
    const prev = buckets.get(hueBin) ?? { count: 0, weight: 0, rSum: 0, gSum: 0, bSum: 0 };
    prev.count += 1;
    prev.weight += weight;
    prev.rSum += r;
    prev.gSum += g;
    prev.bSum += b;
    buckets.set(hueBin, prev);
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.weight - a.weight);
  if (sorted.length === 0) return [...FALLBACK_PALETTE] as [string, string, string];

  const colors = sorted.slice(0, 3).map((b) => rgbToHex(b.rSum / b.count, b.gSum / b.count, b.bSum / b.count));
  while (colors.length < 3) {
    colors.push(FALLBACK_PALETTE[colors.length]);
  }
  return [colors[0], colors[1], colors[2]];
}

/**
 * Used when the WebView cannot decode a format (e.g. HEIF). The original bytes are still
 * archived 1:1 — only the on-screen preview becomes an elegant darkroom placeholder card.
 */
export async function buildPlaceholderPreview(
  fileName: string
): Promise<{ thumbBytes: Uint8Array; width: number; height: number; palette: [string, string, string] }> {
  const width = 1200;
  const height = 900;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, '#1e1b2e');
    g.addColorStop(1, '#07080c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(253, 230, 138, 0.9)';
    ctx.font = '600 46px serif';
    ctx.textAlign = 'center';
    ctx.fillText('原图已无损归档', width / 2, height / 2 - 20);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.6)';
    ctx.font = '28px monospace';
    ctx.fillText(fileName.slice(0, 40), width / 2, height / 2 + 40);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('toBlob failed');
    return {
      thumbBytes: new Uint8Array(await blob.arrayBuffer()),
      width,
      height,
      palette: [...FALLBACK_PALETTE],
    };
  } catch {
    return { thumbBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width, height, palette: [...FALLBACK_PALETTE] };
  }
}

export async function buildPreviewAndPalette(
  bytes: Uint8Array,
  mimeType: string,
  _orientation = 1
): Promise<{ thumbBytes: Uint8Array; width: number; height: number; palette: [string, string, string] }> {
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: mimeType || 'image/jpeg',
  });

  // Modern Chromium / Android WebView decodes imageOrientation='from-image' natively in C++,
  // returning already-oriented visual width/height so we pass orientation=1 to avoid double rotation.
  let source: ImageBitmap | HTMLImageElement;
  let naturalW: number;
  let naturalH: number;
  let revokeUrl: string | null = null;

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    source = bmp;
    naturalW = bmp.width;
    naturalH = bmp.height;
  } else {
    revokeUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image for preview'));
      el.src = revokeUrl!;
    });
    source = img;
    naturalW = img.naturalWidth || 1200;
    naturalH = img.naturalHeight || 900;
  }

  try {
    const { width, height } = computeThumbnailDimensions(naturalW, naturalH, 1, PREVIEW_MAX_EDGE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { thumbBytes: bytes, width: naturalW, height: naturalH, palette: [...FALLBACK_PALETTE] };
    }
    ctx.drawImage(source, 0, 0, width, height);

    // Sample a small 48x48 downscale for ultra-fast color palette extraction
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 48;
    sampleCanvas.height = 48;
    const sCtx = sampleCanvas.getContext('2d');
    let palette: [string, string, string] = [...FALLBACK_PALETTE];
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, 48, 48);
      const imgData = sCtx.getImageData(0, 0, 48, 48);
      palette = extractPaletteFromRgba(imgData.data, 48 * 48);
    }

    const thumbBlob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b ?? blob), 'image/jpeg', 0.88);
    });
    const thumbBuf = await thumbBlob.arrayBuffer();
    return {
      thumbBytes: new Uint8Array(thumbBuf),
      width: naturalW,
      height: naturalH,
      palette,
    };
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    if ('close' in source && typeof source.close === 'function') {
      source.close();
    }
  }
}
