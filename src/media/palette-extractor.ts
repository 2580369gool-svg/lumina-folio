import type { PhotoItem } from '../types/library';

export type ColorFamily = 'all' | 'red' | 'orange' | 'green' | 'blue' | 'purple' | 'mono';

export interface PhotoPaletteEntry {
  photoId: string;
  swatches: [string, string, string, string, string];
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
  family: Exclude<ColorFamily, 'all'>;
  /** Multiple prominent color families present in this photo (allows reuse across color tabs) */
  families?: Array<Exclude<ColorFamily, 'all'>>;
}

export const COLOR_FAMILY_OPTIONS: Array<{ key: ColorFamily; label: string; dot: string }> = [
  { key: 'all', label: '全部', dot: 'conic-gradient(#ef4444, #f59e0b, #22c55e, #3b82f6, #a855f7, #ef4444)' },
  { key: 'red', label: '红暖', dot: '#ef4444' },
  { key: 'orange', label: '橙黄', dot: '#f59e0b' },
  { key: 'green', label: '绿翠', dot: '#22c55e' },
  { key: 'blue', label: '青蓝', dot: '#38bdf8' },
  { key: 'purple', label: '紫粉', dot: '#c084fc' },
  { key: 'mono', label: '黑白灰', dot: '#94a3b8' },
];

const CACHE_KEY = 'lumina_folio_palette_cache_v1';
let memoryFallbackCache: Record<string, PhotoPaletteEntry> = {};

function getSafeLocalStorage(): Storage | null {
  try {
    const s = typeof window !== 'undefined' ? window.localStorage : undefined;
    if (s && typeof s.getItem === 'function' && typeof s.setItem === 'function') {
      return s;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#334155').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return { r: 51, g: 65, b: 85 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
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
    h *= 60;
  }

  return {
    h: Math.round(((h % 360) + 360) % 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function classifyColorFamily(h: number, s: number, l: number): Exclude<ColorFamily, 'all'> {
  if (s < 16 || l < 11 || l > 93) return 'mono';
  const hue = ((h % 360) + 360) % 360;
  if (hue < 20 || hue >= 340) return 'red';
  if (hue < 68) return 'orange';
  if (hue < 165) return 'green';
  if (hue < 252) return 'blue';
  return 'purple';
}

function padFiveSwatches(list: string[]): [string, string, string, string, string] {
  const valid = list.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));
  const fallback = ['#d97706', '#0284c7', '#475569', '#94a3b8', '#1e293b'];
  const out = [...valid];
  let idx = 0;
  while (out.length < 5) {
    out.push(valid[idx % Math.max(1, valid.length)] ?? fallback[out.length]);
    idx += 1;
  }
  return [out[0], out[1], out[2], out[3], out[4]];
}

export function buildFallbackPaletteEntry(photo: PhotoItem): PhotoPaletteEntry {
  const base = photo.palette ?? ['#d97706', '#0369a1', '#312e81'];
  const rgb0 = hexToRgb(base[0]);
  const rgb1 = hexToRgb(base[1]);
  const rgb2 = hexToRgb(base[2]);
  const hsl0 = rgbToHsl(rgb0.r, rgb0.g, rgb0.b);

  const mid1 = rgbToHex((rgb0.r + rgb1.r) / 2, (rgb0.g + rgb1.g) / 2, (rgb0.b + rgb1.b) / 2);
  const mid2 = rgbToHex((rgb1.r + rgb2.r) / 2, (rgb1.g + rgb2.g) / 2, (rgb1.b + rgb2.b) / 2);

  const swatches = padFiveSwatches([base[0], mid1, base[1], mid2, base[2]]);
  const primaryFamily = classifyColorFamily(hsl0.h, hsl0.s, hsl0.l);
  const families = deriveFamiliesFromSwatches(swatches, primaryFamily);

  return {
    photoId: photo.id,
    swatches,
    h: hsl0.h,
    s: hsl0.s,
    l: hsl0.l,
    family: primaryFamily,
    families,
  };
}

function deriveFamiliesFromSwatches(
  swatches: readonly string[],
  primaryFamily: Exclude<ColorFamily, 'all'>
): Array<Exclude<ColorFamily, 'all'>> {
  const result = new Set<Exclude<ColorFamily, 'all'>>([primaryFamily]);
  if (primaryFamily === 'mono') {
    return Array.from(result);
  }
  for (const hex of swatches.slice(0, 4)) {
    const { r, g, b } = hexToRgb(hex);
    const { h, s, l } = rgbToHsl(r, g, b);
    if (s >= 22 && l >= 14 && l <= 88) {
      const fam = classifyColorFamily(h, s, l);
      if (fam !== 'mono') {
        result.add(fam);
      }
    }
  }
  return Array.from(result);
}

/**
 * Returns all prominent color families for a photo (backwards-compatible with older cached entries
 * that only stored a single `family` plus `swatches`).
 */
export function getPhotoColorFamilies(entry: PhotoPaletteEntry): Array<Exclude<ColorFamily, 'all'>> {
  if (Array.isArray(entry.families) && entry.families.length > 0) {
    return entry.families;
  }
  return deriveFamiliesFromSwatches(entry.swatches, entry.family);
}

/**
 * Pure pixel-buffer 5-swatch extractor (expects RGBA Uint8ClampedArray from a 48x48 thumbnail canvas).
 */
export function extractPaletteFromRgba(
  photoId: string,
  data: Uint8ClampedArray
): PhotoPaletteEntry {
  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    weight: number;
    count: number;
  }

  // 12 hue buckets + 3 monochrome buckets (dark / mid / light)
  const buckets: Bucket[] = Array.from({ length: 15 }, () => ({
    rSum: 0,
    gSum: 0,
    bSum: 0,
    weight: 0,
    count: 0,
  }));

  let totalSat = 0;
  let totalLight = 0;
  let sampled = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const { h, s, l } = rgbToHsl(r, g, b);
    sampled += 1;
    totalSat += s;
    totalLight += l;

    let idx: number;
    let weight: number;
    if (s < 15 || l < 10 || l > 94) {
      idx = l < 35 ? 12 : l < 70 ? 13 : 14;
      weight = 0.65;
    } else {
      idx = Math.min(11, Math.floor(h / 30));
      // Favor vivid, mid-luminance tones slightly so dominant aesthetic color leads
      const lumFactor = 1 - Math.abs(l - 50) / 68;
      weight = 1 + (s / 100) * 1.45 * Math.max(0.25, lumFactor);
    }

    const bkt = buckets[idx];
    bkt.rSum += r * weight;
    bkt.gSum += g * weight;
    bkt.bSum += b * weight;
    bkt.weight += weight;
    bkt.count += 1;
  }

  const ranked = buckets
    .map((bkt, idx) => ({ ...bkt, idx }))
    .filter((b) => b.count > 0 && b.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  if (ranked.length === 0 || sampled === 0) {
    return {
      photoId,
      swatches: ['#64748b', '#475569', '#334155', '#94a3b8', '#1e293b'],
      h: 0,
      s: 0,
      l: 45,
      family: 'mono',
      families: ['mono'],
    };
  }

  const topColors = ranked.slice(0, 5).map((b) => {
    const r = b.rSum / b.weight;
    const g = b.gSum / b.weight;
    const bl = b.bSum / b.weight;
    return {
      hex: rgbToHex(r, g, bl),
      hsl: rgbToHsl(r, g, bl),
      isMonoBucket: b.idx >= 12,
      count: b.count,
    };
  });

  const avgSat = totalSat / sampled;
  const avgLight = totalLight / sampled;
  const lead =
    avgSat < 14
      ? topColors[0]
      : topColors.find((c) => !c.isMonoBucket && c.count >= sampled * 0.04) ?? topColors[0];

  const leadH = lead.hsl.h;
  const leadS = avgSat < 14 ? Math.round(avgSat) : lead.hsl.s;
  const leadL = avgSat < 14 ? Math.round(avgLight) : lead.hsl.l;
  const primaryFamily = classifyColorFamily(leadH, leadS, leadL);

  const familySet = new Set<Exclude<ColorFamily, 'all'>>([primaryFamily]);
  if (avgSat >= 14) {
    for (const c of topColors) {
      if (c.isMonoBucket) continue;
      if (c.count >= sampled * 0.08 && c.hsl.s >= 22 && c.hsl.l >= 14 && c.hsl.l <= 88) {
        const fam = classifyColorFamily(c.hsl.h, c.hsl.s, c.hsl.l);
        if (fam !== 'mono') {
          familySet.add(fam);
        }
      }
    }
  }

  return {
    photoId,
    swatches: padFiveSwatches(topColors.map((c) => c.hex)),
    h: leadH,
    s: leadS,
    l: leadL,
    family: primaryFamily,
    families: Array.from(familySet),
  };
}

/**
 * Extracts 5 dominant hex colors + HSL strictly from the small thumbnail URL on a 48x48 offscreen canvas.
 */
export async function extractPaletteFromThumbnail(
  photo: PhotoItem,
  thumbUrl: string
): Promise<PhotoPaletteEntry> {
  if (
    !thumbUrl ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return buildFallbackPaletteEntry(photo);
  }

  return new Promise<PhotoPaletteEntry>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (entry: PhotoPaletteEntry) => {
      if (settled) return;
      settled = true;
      resolve(entry);
    };

    const timeout = setTimeout(() => finish(buildFallbackPaletteEntry(photo)), 2200);

    img.onload = () => {
      clearTimeout(timeout);
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(buildFallbackPaletteEntry(photo));
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const imageData = ctx.getImageData(0, 0, size, size);
        finish(extractPaletteFromRgba(photo.id, imageData.data));
      } catch {
        finish(buildFallbackPaletteEntry(photo));
      }
    };
    img.onerror = () => {
      clearTimeout(timeout);
      finish(buildFallbackPaletteEntry(photo));
    };
    img.src = thumbUrl;
  });
}

export function loadPaletteCache(): Record<string, PhotoPaletteEntry> {
  const storage = getSafeLocalStorage();
  if (!storage) return { ...memoryFallbackCache };
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, PhotoPaletteEntry>;
  } catch {
    return {};
  }
}

export function savePaletteCache(cache: Record<string, PhotoPaletteEntry>): void {
  const storage = getSafeLocalStorage();
  if (!storage) {
    memoryFallbackCache = { ...cache };
    return;
  }
  try {
    storage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function removePaletteCacheEntry(photoId: string): void {
  const cache = loadPaletteCache();
  if (photoId in cache) {
    delete cache[photoId];
    savePaletteCache(cache);
  }
}

/**
 * Sorts photos into a continuous rainbow wall: chromatic photos by hue (0..360),
 * monochrome photos gracefully at the end ordered by lightness.
 */
export function sortPhotosBySpectrum(
  photos: PhotoItem[],
  palettes: Record<string, PhotoPaletteEntry>,
  family: ColorFamily
): PhotoItem[] {
  const filtered =
    family === 'all'
      ? photos
      : photos.filter((p) => {
          const entry = palettes[p.id] ?? buildFallbackPaletteEntry(p);
          return getPhotoColorFamilies(entry).includes(family);
        });

  return [...filtered].sort((a, b) => {
    const pa = palettes[a.id] ?? buildFallbackPaletteEntry(a);
    const pb = palettes[b.id] ?? buildFallbackPaletteEntry(b);
    if (family !== 'all') {
      // Primary matches rank slightly ahead of secondary multi-color matches
      const aPrimary = pa.family === family ? 0 : 1;
      const bPrimary = pb.family === family ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
    }
    const aMono = pa.family === 'mono' ? 1 : 0;
    const bMono = pb.family === 'mono' ? 1 : 0;
    if (aMono !== bMono) return aMono - bMono;
    if (aMono === 1) return pb.l - pa.l;
    if (pa.h !== pb.h) return pa.h - pb.h;
    return pb.s - pa.s;
  });
}

/**
 * Non-blocking idle-time batch scheduler for scanning 100+ photos without dropping frames.
 */
export function schedulePaletteExtractionBatch(
  photos: PhotoItem[],
  thumbUrls: Record<string, string>,
  existingCache: Record<string, PhotoPaletteEntry>,
  onBatchComplete: (updates: Record<string, PhotoPaletteEntry>) => void
): () => void {
  const missing = photos.filter((p) => !existingCache[p.id] && Boolean(thumbUrls[p.id]));
  if (missing.length === 0) return () => undefined;

  let cancelled = false;
  let cursor = 0;
  let idleHandle: number | ReturnType<typeof setTimeout> | null = null;
  const BATCH_SIZE = 4;

  const scheduleNext = (fn: () => void) => {
    if (cancelled) return;
    if (typeof window !== 'undefined' && typeof (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback === 'function') {
      const ric = (window as unknown as {
        requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
      }).requestIdleCallback;
      idleHandle = ric(fn, { timeout: 180 });
    } else {
      idleHandle = setTimeout(fn, 32);
    }
  };

  const runChunk = async () => {
    if (cancelled || cursor >= missing.length) return;
    const slice = missing.slice(cursor, cursor + BATCH_SIZE);
    cursor += BATCH_SIZE;

    const updates: Record<string, PhotoPaletteEntry> = {};
    for (const photo of slice) {
      if (cancelled) return;
      const url = thumbUrls[photo.id];
      if (!url) continue;
      updates[photo.id] = await extractPaletteFromThumbnail(photo, url);
    }

    if (!cancelled && Object.keys(updates).length > 0) {
      onBatchComplete(updates);
    }
    if (!cancelled && cursor < missing.length) {
      scheduleNext(() => {
        void runChunk();
      });
    }
  };

  scheduleNext(() => {
    void runChunk();
  });

  return () => {
    cancelled = true;
    if (idleHandle !== null) {
      if (
        typeof window !== 'undefined' &&
        typeof (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback ===
          'function' &&
        typeof idleHandle === 'number'
      ) {
        (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idleHandle);
      } else {
        clearTimeout(idleHandle as ReturnType<typeof setTimeout>);
      }
    }
  };
}
