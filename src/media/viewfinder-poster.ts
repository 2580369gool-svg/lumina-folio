import type { CameraDeviceSpec } from '../data/camera-devices';

export type PosterAspectRatio = 'original' | '4:5' | '3:4' | '1:1';
export type PosterBackgroundMode = 'blur' | 'solid';

export interface PaperColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const PAPER_COLOR_PRESETS: PaperColorPreset[] = [
  { id: 'rice-white', label: '米白', hex: '#F4F1EA' },
  { id: 'sand', label: '沙色', hex: '#E5DACB' },
  { id: 'terracotta', label: '陶土', hex: '#C9A795' },
  { id: 'sage', label: '鼠尾草', hex: '#BAC4B8' },
  { id: 'warm-gray', label: '暖灰', hex: '#CFCBC4' },
  { id: 'mist-blue', label: '雾蓝', hex: '#C3CED8' },
];

export const ASPECT_RATIO_OPTIONS: Array<{ key: PosterAspectRatio; label: string }> = [
  { key: 'original', label: '原图' },
  { key: '4:5', label: '4:5' },
  { key: '3:4', label: '3:4' },
  { key: '1:1', label: '1:1' },
];

export interface ViewfinderPosterState {
  aspectRatio: PosterAspectRatio;
  zoom: number; // 1.0 .. 2.0
  panX: number; // -1 .. 1 (fraction of available pan range)
  panY: number; // -1 .. 1 (fraction of available pan range)
  backgroundMode: PosterBackgroundMode;
  solidColor: string;
}

export const DEFAULT_POSTER_STATE: ViewfinderPosterState = {
  aspectRatio: '4:5',
  zoom: 1,
  panX: 0,
  panY: 0,
  backgroundMode: 'blur',
  solidColor: PAPER_COLOR_PRESETS[0].hex,
};

export interface PosterLayoutGeometry {
  canvasW: number;
  canvasH: number;
  topH: number;
  bottomY: number;
  bottomH: number;
  deviceRect: { x: number; y: number; w: number; h: number };
  screenRect: { x: number; y: number; w: number; h: number; r: number };
}

export interface SourceCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function resolveBottomAspectRatio(
  aspectRatio: PosterAspectRatio,
  photoW: number,
  photoH: number
): number {
  switch (aspectRatio) {
    case '4:5':
      return 4 / 5;
    case '3:4':
      return 3 / 4;
    case '1:1':
      return 1;
    case 'original':
    default: {
      const safeW = Math.max(1, photoW || 4);
      const safeH = Math.max(1, photoH || 3);
      // Guard extreme panoramas so poster stays aesthetically balanced on mobile screens
      return clamp(safeW / safeH, 0.56, 1.85);
    }
  }
}

/**
 * Computes exact layout geometry shared by both live preview and HD export canvas.
 */
export function computePosterLayout(
  canvasW: number,
  photoW: number,
  photoH: number,
  device: CameraDeviceSpec,
  aspectRatio: PosterAspectRatio
): PosterLayoutGeometry {
  const bottomRatio = resolveBottomAspectRatio(aspectRatio, photoW, photoH);
  const bottomH = Math.round(canvasW / bottomRatio);
  // Top hero stage height: generous room for both landscape cameras and tall Pocket 3
  const isVerticalDevice = device.height > device.width * 1.3;
  const topH = Math.round(canvasW * (isVerticalDevice ? 0.78 : 0.72));
  const canvasH = topH + bottomH;

  // Fit device inside top stage with balanced breathing room
  const maxDevW = canvasW * (isVerticalDevice ? 0.34 : 0.76);
  const maxDevH = topH * (isVerticalDevice ? 0.86 : 0.8);
  const devScale = Math.min(maxDevW / Math.max(1, device.width), maxDevH / Math.max(1, device.height));
  const devW = device.width * devScale;
  const devH = device.height * devScale;
  const devX = (canvasW - devW) * 0.5;
  const devY = (topH - devH) * 0.52;

  const sr = device.screenRect;
  const screenX = devX + sr.x * devW;
  const screenY = devY + sr.y * devH;
  const screenW = sr.w * devW;
  const screenH = sr.h * devH;
  const screenR = device.cornerRadiusRatio * Math.max(devW, devH);

  return {
    canvasW,
    canvasH,
    topH,
    bottomY: topH,
    bottomH,
    deviceRect: { x: devX, y: devY, w: devW, h: devH },
    screenRect: { x: screenX, y: screenY, w: screenW, h: screenH, r: screenR },
  };
}

/**
 * Computes cover-crop source rect for a target box given zoom (1..2) and normalized pan (-1..1).
 */
export function computeCoverCropRect(
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  zoom: number,
  panX: number,
  panY: number
): SourceCropRect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeDestRatio = Math.max(0.05, destW / Math.max(1, destH));
  const srcRatio = safeSrcW / safeSrcH;
  const safeZoom = clamp(zoom, 1, 2);

  let baseSw: number;
  let baseSh: number;
  if (srcRatio > safeDestRatio) {
    baseSh = safeSrcH;
    baseSw = safeSrcH * safeDestRatio;
  } else {
    baseSw = safeSrcW;
    baseSh = safeSrcW / safeDestRatio;
  }

  const sw = baseSw / safeZoom;
  const sh = baseSh / safeZoom;
  const maxOffsetX = Math.max(0, (safeSrcW - sw) * 0.5);
  const maxOffsetY = Math.max(0, (safeSrcH - sh) * 0.5);

  const cx = safeSrcW * 0.5 - clamp(panX, -1, 1) * maxOffsetX;
  const cy = safeSrcH * 0.5 - clamp(panY, -1, 1) * maxOffsetY;

  return {
    sx: clamp(cx - sw * 0.5, 0, Math.max(0, safeSrcW - sw)),
    sy: clamp(cy - sh * 0.5, 0, Math.max(0, safeSrcH - sh)),
    sw,
    sh,
  };
}

/**
 * Fast, WebView-safe separable box blur on a tiny RGBA buffer (96x96).
 * Runs in <0.4ms without relying on ctx.filter or large GPU backdrop tiles.
 */
function boxBlurRgba(data: Uint8ClampedArray, w: number, h: number, radius: number): void {
  if (radius < 1) return;
  const temp = new Uint8ClampedArray(data.length);
  const win = radius * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w * 4;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const ix = clamp(k, 0, w - 1) * 4 + rowOff;
      rSum += data[ix];
      gSum += data[ix + 1];
      bSum += data[ix + 2];
    }
    for (let x = 0; x < w; x += 1) {
      const dst = rowOff + x * 4;
      temp[dst] = Math.round(rSum / win);
      temp[dst + 1] = Math.round(gSum / win);
      temp[dst + 2] = Math.round(bSum / win);
      temp[dst + 3] = 255;

      const removeIdx = rowOff + clamp(x - radius, 0, w - 1) * 4;
      const addIdx = rowOff + clamp(x + radius + 1, 0, w - 1) * 4;
      rSum += data[addIdx] - data[removeIdx];
      gSum += data[addIdx + 1] - data[removeIdx + 1];
      bSum += data[addIdx + 2] - data[removeIdx + 2];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x += 1) {
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const iy = clamp(k, 0, h - 1) * w * 4 + x * 4;
      rSum += temp[iy];
      gSum += temp[iy + 1];
      bSum += temp[iy + 2];
    }
    for (let y = 0; y < h; y += 1) {
      const dst = (y * w + x) * 4;
      data[dst] = Math.round(rSum / win);
      data[dst + 1] = Math.round(gSum / win);
      data[dst + 2] = Math.round(bSum / win);
      data[dst + 3] = 255;

      const removeIdx = clamp(y - radius, 0, h - 1) * w * 4 + x * 4;
      const addIdx = clamp(y + radius + 1, 0, h - 1) * w * 4 + x * 4;
      rSum += temp[addIdx] - temp[removeIdx];
      gSum += temp[addIdx + 1] - temp[removeIdx + 1];
      bSum += temp[addIdx + 2] - temp[removeIdx + 2];
    }
  }
}

export function buildBlurredTopCanvas(
  photoImg: CanvasImageSource,
  srcW: number,
  srcH: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const size = 96;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const crop = computeCoverCropRect(srcW, srcH, size, size, 1, 0, 0);
  ctx.drawImage(photoImg, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size, size);

  try {
    const imgData = ctx.getImageData(0, 0, size, size);
    // 3 separable box-blur passes closely approximate a strong smooth Gaussian blur
    boxBlurRgba(imgData.data, size, size, 7);
    boxBlurRgba(imgData.data, size, size, 6);
    boxBlurRgba(imgData.data, size, size, 5);
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback if getImageData is unavailable in test environment
  }
  return off;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export interface RenderPosterParams {
  canvas: HTMLCanvasElement;
  canvasW: number;
  photoImg: HTMLImageElement;
  deviceImg: HTMLImageElement | null;
  device: CameraDeviceSpec;
  state: ViewfinderPosterState;
  cachedBlurCanvas?: HTMLCanvasElement | null;
}

/**
 * 4-Layer Viewfinder Poster Compositor:
 * 1. Upper backdrop (96x96 Gaussian-blurred photo + soft vignette OR solid paper/palette color)
 * 2. Lower primary photo (aspect ratio + zoom + pan cover crop)
 * 3. Camera LCD screen layer (synchronized crop inside screenRect + inner shadow + glass sheen)
 * 4. Camera backplate foreground layer (soft floor shadow + transparent WebP camera shell)
 */
export function renderViewfinderPoster({
  canvas,
  canvasW,
  photoImg,
  deviceImg,
  device,
  state,
  cachedBlurCanvas,
}: RenderPosterParams): PosterLayoutGeometry {
  const srcW = photoImg.naturalWidth || photoImg.width || 1200;
  const srcH = photoImg.naturalHeight || photoImg.height || 900;
  const layout = computePosterLayout(canvasW, srcW, srcH, device, state.aspectRatio);

  if (canvas.width !== layout.canvasW || canvas.height !== layout.canvasH) {
    canvas.width = layout.canvasW;
    canvas.height = layout.canvasH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return layout;

  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }

  // ==================== LAYER 1: UPPER STAGE BACKDROP ====================
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, layout.canvasW, layout.topH);
  ctx.clip();

  if (state.backgroundMode === 'blur') {
    const blurSrc = cachedBlurCanvas ?? buildBlurredTopCanvas(photoImg, srcW, srcH);
    if (blurSrc) {
      // Slightly over-bleed blurred canvas so edge darkening never shows
      const pad = Math.round(layout.canvasW * 0.05);
      ctx.drawImage(blurSrc, -pad, -pad, layout.canvasW + pad * 2, layout.topH + pad * 2);
      if (!cachedBlurCanvas) {
        blurSrc.width = 0;
        blurSrc.height = 0;
      }
    } else {
      ctx.fillStyle = '#141720';
      ctx.fillRect(0, 0, layout.canvasW, layout.topH);
    }

    // Soft studio vignette for depth & crisp camera separation
    const cx = layout.canvasW * 0.5;
    const cy = layout.topH * 0.5;
    const grad = ctx.createRadialGradient(
      cx,
      cy,
      Math.min(layout.canvasW, layout.topH) * 0.16,
      cx,
      cy,
      Math.max(layout.canvasW, layout.topH) * 0.78
    );
    grad.addColorStop(0, 'rgba(8, 10, 16, 0.06)');
    grad.addColorStop(0.65, 'rgba(8, 10, 16, 0.28)');
    grad.addColorStop(1, 'rgba(5, 7, 12, 0.56)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, layout.canvasW, layout.topH);
  } else {
    ctx.fillStyle = state.solidColor || PAPER_COLOR_PRESETS[0].hex;
    ctx.fillRect(0, 0, layout.canvasW, layout.topH);
    // Subtle paper lighting sheen so matte backdrop feels tactile
    const paperGrad = ctx.createLinearGradient(0, 0, 0, layout.topH);
    paperGrad.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    paperGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    paperGrad.addColorStop(1, 'rgba(0, 0, 0, 0.07)');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(0, 0, layout.canvasW, layout.topH);
  }
  ctx.restore();

  // ==================== LAYER 2: LOWER PRIMARY PHOTO ====================
  const mainCrop = computeCoverCropRect(
    srcW,
    srcH,
    layout.canvasW,
    layout.bottomH,
    state.zoom,
    state.panX,
    state.panY
  );
  ctx.drawImage(
    photoImg,
    mainCrop.sx,
    mainCrop.sy,
    mainCrop.sw,
    mainCrop.sh,
    0,
    layout.bottomY,
    layout.canvasW,
    layout.bottomH
  );

  // Crisp hairline seam between upper stage and lower print
  ctx.fillStyle = state.backgroundMode === 'blur' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.08)';
  ctx.fillRect(0, layout.bottomY, layout.canvasW, Math.max(1, Math.round(layout.canvasW * 0.0014)));

  // ==================== LAYER 3: LCD SCREEN CONTENT ====================
  const { x: sx, y: sy, w: sw, h: sh, r: sr } = layout.screenRect;
  // Micro-bleed (1.5px) ensures WebP cutout edge overlaps cleanly with zero sub-pixel seams
  const bleed = Math.max(1.2, layout.canvasW * 0.0016);

  ctx.save();
  traceRoundedRect(ctx, sx - bleed, sy - bleed, sw + bleed * 2, sh + bleed * 2, sr + bleed * 0.5);
  ctx.clip();

  // Synchronized crop from the exact active region shown in the lower print
  const lcdCrop = computeCoverCropRect(
    mainCrop.sw,
    mainCrop.sh,
    sw + bleed * 2,
    sh + bleed * 2,
    1,
    0,
    0
  );
  ctx.drawImage(
    photoImg,
    mainCrop.sx + lcdCrop.sx,
    mainCrop.sy + lcdCrop.sy,
    lcdCrop.sw,
    lcdCrop.sh,
    sx - bleed,
    sy - bleed,
    sw + bleed * 2,
    sh + bleed * 2
  );

  // Subtle recessed LCD inner shadow
  const insetDepth = Math.max(4, Math.min(sw, sh) * 0.045);
  const topShadow = ctx.createLinearGradient(sx, sy, sx, sy + insetDepth);
  topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
  topShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(sx - bleed, sy - bleed, sw + bleed * 2, insetDepth + bleed);

  const leftShadow = ctx.createLinearGradient(sx, sy, sx + insetDepth * 0.85, sy);
  leftShadow.addColorStop(0, 'rgba(0, 0, 0, 0.22)');
  leftShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(sx - bleed, sy - bleed, insetDepth + bleed, sh + bleed * 2);

  // Soft diagonal optical glass sheen
  const sheen = ctx.createLinearGradient(sx, sy, sx + sw * 0.85, sy + sh * 0.9);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.03)');
  ctx.fillStyle = sheen;
  ctx.fillRect(sx - bleed, sy - bleed, sw + bleed * 2, sh + bleed * 2);
  ctx.restore();

  // ==================== LAYER 4: CAMERA BACKPLATE FOREGROUND ====================
  const { x: dx, y: dy, w: dw, h: dh } = layout.deviceRect;

  // Soft grounded floor shadow beneath camera body (drawn beneath body, clipped to upper stage)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, layout.canvasW, layout.topH);
  ctx.clip();
  const shadowCx = dx + dw * 0.5;
  const shadowCy = dy + dh * 0.965;
  const shadowRx = dw * 0.44;
  const shadowRy = Math.max(6, dh * 0.042);
  ctx.translate(shadowCx, shadowCy);
  ctx.scale(1, shadowRy / Math.max(1, shadowRx));
  const floorShadow = ctx.createRadialGradient(0, 0, shadowRx * 0.15, 0, 0, shadowRx);
  floorShadow.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
  floorShadow.addColorStop(0.6, 'rgba(0, 0, 0, 0.18)');
  floorShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = floorShadow;
  ctx.beginPath();
  ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (deviceImg) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = Math.max(8, layout.canvasW * 0.022);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(4, layout.canvasW * 0.012);
    ctx.drawImage(deviceImg, dx, dy, dw, dh);
    ctx.restore();
  }

  return layout;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadHtmlImage(src: string, useCache = false): Promise<HTMLImageElement> {
  if (useCache && imageCache.has(src)) {
    return imageCache.get(src)!;
  }
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (useCache) imageCache.delete(src);
      reject(new Error(`Failed to load image: ${src}`));
    };
    img.src = src;
  });
  if (useCache) {
    imageCache.set(src, promise);
  }
  return promise;
}

export function releaseCanvasMemory(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export async function exportViewfinderPosterJpeg(options: {
  photoSrc: string;
  device: CameraDeviceSpec;
  state: ViewfinderPosterState;
  exportWidth?: number;
  quality?: number;
}): Promise<{ blob: Blob; width: number; height: number }> {
  const { photoSrc, device, state, exportWidth = 1440, quality = 0.92 } = options;
  const [photoImg, deviceImg] = await Promise.all([
    loadHtmlImage(photoSrc, false),
    loadHtmlImage(device.imageSrc, true),
  ]);

  const offCanvas = document.createElement('canvas');
  try {
    const layout = renderViewfinderPoster({
      canvas: offCanvas,
      canvasW: exportWidth,
      photoImg,
      deviceImg,
      device,
      state,
    });

    const blob = await new Promise<Blob>((resolve, reject) => {
      offCanvas.toBlob(
        (res) => {
          if (res) resolve(res);
          else reject(new Error('海报编码失败'));
        },
        'image/jpeg',
        quality
      );
    });

    return { blob, width: layout.canvasW, height: layout.canvasH };
  } finally {
    releaseCanvasMemory(offCanvas);
  }
}
