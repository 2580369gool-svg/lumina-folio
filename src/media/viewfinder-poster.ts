import type { CameraDeviceSpec } from '../data/camera-devices';

export type PosterAspectRatio = 'original' | '4:5' | '3:4' | '1:1';
export type PosterBackgroundMode = 'blur' | 'solid';
export type DeviceOrientation = 'landscape' | 'portrait';
export type ScreenFitMode = 'cover' | 'contain';
export type PosterLayoutMode = 'top-bottom' | 'side-by-side';

export interface PosterRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
  zoom: number; // 1.0 .. 3.0
  panX: number; // -1 .. 1 (fraction of available pan range)
  panY: number; // -1 .. 1 (fraction of available pan range)
  backgroundMode: PosterBackgroundMode;
  solidColor: string;
  deviceOrientation: DeviceOrientation;
  screenFit: ScreenFitMode;
}

export const DEFAULT_POSTER_STATE: ViewfinderPosterState = {
  aspectRatio: 'original',
  zoom: 1,
  panX: 0,
  panY: 0,
  backgroundMode: 'blur',
  solidColor: PAPER_COLOR_PRESETS[0].hex,
  deviceOrientation: 'landscape',
  screenFit: 'cover',
};

export interface PosterLayoutGeometry {
  layoutMode: PosterLayoutMode;
  canvasW: number;
  canvasH: number;
  topH: number;
  bottomY: number;
  bottomH: number;
  backdropRect: PosterRect;
  photoRect: PosterRect;
  rotated90CW: boolean;
  deviceRect: PosterRect;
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

export function isNativeVerticalDevice(device: CameraDeviceSpec): boolean {
  return device.height > device.width * 1.3;
}

export function isPortraitPhoto(photoW: number, photoH: number): boolean {
  const safeW = Math.max(1, photoW || 4);
  const safeH = Math.max(1, photoH || 3);
  return safeH > safeW * 1.02;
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
      return clamp(safeW / safeH, 0.56, 1.85);
    }
  }
}

/**
 * Computes exact layout geometry shared by both live preview and HD export canvas.
 * - Portrait photos (height > width * 1.02) automatically use side-by-side layout:
 *   left 50% primary portrait photo, right 50% blurred/solid backdrop + upright or 90deg CW vertical camera.
 * - Landscape / square photos keep the classic top-bottom layout unchanged.
 */
export function computePosterLayout(
  canvasW: number,
  photoW: number,
  photoH: number,
  device: CameraDeviceSpec,
  aspectRatio: PosterAspectRatio,
  deviceOrientation: DeviceOrientation = 'landscape'
): PosterLayoutGeometry {
  const layoutMode: PosterLayoutMode = isPortraitPhoto(photoW, photoH)
    ? 'side-by-side'
    : 'top-bottom';
  const photoRatio = resolveBottomAspectRatio(aspectRatio, photoW, photoH);

  const nativeVertical = isNativeVerticalDevice(device);
  const rotated90CW = !nativeVertical && deviceOrientation === 'portrait';

  const effW = rotated90CW ? device.height : device.width;
  const effH = rotated90CW ? device.width : device.height;

  let canvasH: number;
  let topH: number;
  let bottomY: number;
  let bottomH: number;
  let backdropRect: PosterRect;
  let photoRect: PosterRect;
  let devW: number;
  let devH: number;
  let devX: number;
  let devY: number;

  if (layoutMode === 'side-by-side') {
    const leftW = Math.round(canvasW * 0.5);
    const rightW = canvasW - leftW;
    canvasH = Math.round(leftW / photoRatio);
    topH = 0;
    bottomY = 0;
    bottomH = canvasH;

    photoRect = { x: 0, y: 0, w: leftW, h: canvasH };
    backdropRect = { x: leftW, y: 0, w: rightW, h: canvasH };

    const maxDevW = rightW * (nativeVertical ? 0.44 : rotated90CW ? 0.72 : 0.84);
    const maxDevH = canvasH * (nativeVertical ? 0.82 : rotated90CW ? 0.76 : 0.68);
    const devScale = Math.min(maxDevW / Math.max(1, effW), maxDevH / Math.max(1, effH));
    devW = effW * devScale;
    devH = effH * devScale;
    devX = backdropRect.x + (backdropRect.w - devW) * 0.5;
    devY = backdropRect.y + (backdropRect.h - devH) * 0.5;
  } else {
    bottomH = Math.round(canvasW / photoRatio);
    const topRatio = nativeVertical ? 0.78 : rotated90CW ? 0.84 : 0.68;
    topH = Math.round(canvasW * topRatio);
    bottomY = topH;
    canvasH = topH + bottomH;

    backdropRect = { x: 0, y: 0, w: canvasW, h: topH };
    photoRect = { x: 0, y: topH, w: canvasW, h: bottomH };

    const maxDevW = canvasW * (nativeVertical ? 0.36 : rotated90CW ? 0.72 : 0.84);
    const maxDevH = topH * (nativeVertical ? 0.88 : rotated90CW ? 0.88 : 0.85);
    const devScale = Math.min(maxDevW / Math.max(1, effW), maxDevH / Math.max(1, effH));
    devW = effW * devScale;
    devH = effH * devScale;
    devX = (canvasW - devW) * 0.5;
    devY = (topH - devH) * 0.52;
  }

  const sr = device.screenRect;
  // Exact 90deg CW (+PI/2) transform: (u, v) -> (1 - v, u)
  // Places grip & buttons at bottom, EVF on right, and LCD cleanly in upper-left.
  const normScreen = rotated90CW
    ? {
        x: 1 - (sr.y + sr.h),
        y: sr.x,
        w: sr.h,
        h: sr.w,
      }
    : sr;

  const screenX = devX + normScreen.x * devW;
  const screenY = devY + normScreen.y * devH;
  const screenW = normScreen.w * devW;
  const screenH = normScreen.h * devH;
  const screenR = device.cornerRadiusRatio * Math.max(devW, devH);

  return {
    layoutMode,
    canvasW,
    canvasH,
    topH,
    bottomY,
    bottomH,
    backdropRect,
    photoRect,
    rotated90CW,
    deviceRect: { x: devX, y: devY, w: devW, h: devH },
    screenRect: { x: screenX, y: screenY, w: screenW, h: screenH, r: screenR },
  };
}

/**
 * Computes cover-crop source rect for a target box given zoom (1..3) and normalized pan (-1..1).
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
  const safeZoom = clamp(zoom, 1, 3);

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
  /**
   * When false (120Hz interactive preview), replaces expensive GPU alpha-mask ctx.shadowBlur
   * with a <0.1ms soft radial shadow so dragging/pinching stays locked at 120fps on Android WebView.
   */
  highQuality?: boolean;
}

/**
 * 4-Layer Viewfinder Poster Compositor:
 * 1. Stage backdrop (96x96 Gaussian-blurred photo + soft vignette OR solid paper/palette color)
 * 2. Primary photo (bottom half for landscape/square; left half for portrait photos)
 * 3. Camera LCD screen layer (cover or contain inside screenRect + inner shadow + glass sheen)
 * 4. Camera backplate foreground layer (soft grounded shadow + transparent WebP, supports 90deg CW portrait grip)
 */
export function renderViewfinderPoster({
  canvas,
  canvasW,
  photoImg,
  deviceImg,
  device,
  state,
  cachedBlurCanvas,
  highQuality = false,
}: RenderPosterParams): PosterLayoutGeometry {
  const srcW = photoImg.naturalWidth || photoImg.width || 1200;
  const srcH = photoImg.naturalHeight || photoImg.height || 900;
  const layout = computePosterLayout(
    canvasW,
    srcW,
    srcH,
    device,
    state.aspectRatio,
    state.deviceOrientation
  );

  if (canvas.width !== layout.canvasW || canvas.height !== layout.canvasH) {
    canvas.width = layout.canvasW;
    canvas.height = layout.canvasH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return layout;

  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = highQuality ? 'high' : 'medium';
  }

  const { backdropRect: br, photoRect: pr } = layout;

  // ==================== LAYER 1: STAGE BACKDROP ====================
  ctx.save();
  ctx.beginPath();
  ctx.rect(br.x, br.y, br.w, br.h);
  ctx.clip();

  if (state.backgroundMode === 'blur') {
    const blurSrc = cachedBlurCanvas ?? buildBlurredTopCanvas(photoImg, srcW, srcH);
    if (blurSrc) {
      const pad = Math.round(Math.max(br.w, br.h) * 0.06);
      ctx.drawImage(blurSrc, br.x - pad, br.y - pad, br.w + pad * 2, br.h + pad * 2);
      if (!cachedBlurCanvas) {
        blurSrc.width = 0;
        blurSrc.height = 0;
      }
    } else {
      ctx.fillStyle = '#141720';
      ctx.fillRect(br.x, br.y, br.w, br.h);
    }

    const cx = br.x + br.w * 0.5;
    const cy = br.y + br.h * 0.5;
    const grad = ctx.createRadialGradient(
      cx,
      cy,
      Math.min(br.w, br.h) * 0.18,
      cx,
      cy,
      Math.max(br.w, br.h) * 0.82
    );
    grad.addColorStop(0, 'rgba(8, 10, 16, 0.04)');
    grad.addColorStop(0.65, 'rgba(8, 10, 16, 0.24)');
    grad.addColorStop(1, 'rgba(5, 7, 12, 0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(br.x, br.y, br.w, br.h);
  } else {
    ctx.fillStyle = state.solidColor || PAPER_COLOR_PRESETS[0].hex;
    ctx.fillRect(br.x, br.y, br.w, br.h);
    const paperGrad =
      layout.layoutMode === 'side-by-side'
        ? ctx.createLinearGradient(br.x, br.y, br.x + br.w, br.y + br.h)
        : ctx.createLinearGradient(br.x, br.y, br.x, br.y + br.h);
    paperGrad.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    paperGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    paperGrad.addColorStop(1, 'rgba(0, 0, 0, 0.07)');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(br.x, br.y, br.w, br.h);
  }
  ctx.restore();

  // ==================== LAYER 2: PRIMARY PHOTO ====================
  const mainCrop = computeCoverCropRect(
    srcW,
    srcH,
    pr.w,
    pr.h,
    state.zoom,
    state.panX,
    state.panY
  );
  ctx.drawImage(photoImg, mainCrop.sx, mainCrop.sy, mainCrop.sw, mainCrop.sh, pr.x, pr.y, pr.w, pr.h);

  const seamThickness = Math.max(1, Math.round(layout.canvasW * 0.0012));
  if (layout.layoutMode === 'side-by-side') {
    if (state.backgroundMode === 'blur') {
      const featherW = Math.max(6, Math.round(br.w * 0.06));
      const seamGrad = ctx.createLinearGradient(br.x - featherW * 0.35, 0, br.x + featherW, 0);
      seamGrad.addColorStop(0, 'rgba(5, 7, 12, 0)');
      seamGrad.addColorStop(0.32, 'rgba(5, 7, 12, 0.34)');
      seamGrad.addColorStop(1, 'rgba(5, 7, 12, 0)');
      ctx.fillStyle = seamGrad;
      ctx.fillRect(br.x - featherW * 0.35, 0, featherW * 1.35, layout.canvasH);
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      ctx.fillRect(br.x, 0, seamThickness, layout.canvasH);
    }
  } else {
    ctx.fillStyle =
      state.backgroundMode === 'blur' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(0, pr.y, layout.canvasW, seamThickness);
  }

  // ==================== LAYER 2.5: CAMERA BACK SHADOWS (STRICTLY BEHIND LCD & BODY) ====================
  // Must be painted BEFORE Layer 3 (LCD screen) so the ambient shadow never darkens the transparent LCD cutout!
  const { x: dx, y: dy, w: dw, h: dh } = layout.deviceRect;

  ctx.save();
  ctx.beginPath();
  ctx.rect(br.x, br.y, br.w, br.h);
  ctx.clip();

  // Fast radial ambient body shadow behind camera (avoids slow GPU alpha-blur on 120Hz preview)
  if (!highQuality) {
    const ambCx = dx + dw * 0.5;
    const ambCy = dy + dh * 0.54;
    const ambRx = dw * 0.56;
    const ambRy = dh * 0.52;
    ctx.save();
    ctx.translate(ambCx, ambCy);
    ctx.scale(1, ambRy / Math.max(1, ambRx));
    const ambientGrad = ctx.createRadialGradient(0, 0, ambRx * 0.25, 0, 0, ambRx);
    ambientGrad.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
    ambientGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.14)');
    ambientGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = ambientGrad;
    ctx.beginPath();
    ctx.arc(0, 0, ambRx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Grounded floor shadow directly under camera base
  const shadowCx = dx + dw * 0.5;
  const shadowCy = dy + dh * 0.968;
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

  // ==================== LAYER 3: LCD SCREEN CONTENT ====================
  const { x: sx, y: sy, w: sw, h: sh, r: sr } = layout.screenRect;
  const bleed = Math.max(1.2, layout.canvasW * 0.0014);
  const bx = sx - bleed;
  const by = sy - bleed;
  const bw = sw + bleed * 2;
  const bh = sh + bleed * 2;

  ctx.save();
  traceRoundedRect(ctx, bx, by, bw, bh, sr + bleed * 0.5);
  ctx.clip();

  if (state.screenFit === 'contain') {
    // True camera playback look: deep matte OLED black pillars around full uncut composition
    ctx.fillStyle = '#090b10';
    ctx.fillRect(bx, by, bw, bh);
    const scale = Math.min(sw / Math.max(1, mainCrop.sw), sh / Math.max(1, mainCrop.sh));
    const drawW = mainCrop.sw * scale;
    const drawH = mainCrop.sh * scale;
    const drawX = sx + (sw - drawW) * 0.5;
    const drawY = sy + (sh - drawH) * 0.5;
    ctx.drawImage(
      photoImg,
      mainCrop.sx,
      mainCrop.sy,
      mainCrop.sw,
      mainCrop.sh,
      drawX,
      drawY,
      drawW,
      drawH
    );
  } else {
    const lcdCrop = computeCoverCropRect(mainCrop.sw, mainCrop.sh, bw, bh, 1, 0, 0);
    ctx.drawImage(
      photoImg,
      mainCrop.sx + lcdCrop.sx,
      mainCrop.sy + lcdCrop.sy,
      lcdCrop.sw,
      lcdCrop.sh,
      bx,
      by,
      bw,
      bh
    );
  }

  // Subtle recessed LCD inner shadow
  const insetDepth = Math.max(4, Math.min(sw, sh) * 0.045);
  const topShadow = ctx.createLinearGradient(sx, sy, sx, sy + insetDepth);
  topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.32)');
  topShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(bx, by, bw, insetDepth + bleed);

  const leftShadow = ctx.createLinearGradient(sx, sy, sx + insetDepth * 0.85, sy);
  leftShadow.addColorStop(0, 'rgba(0, 0, 0, 0.20)');
  leftShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(bx, by, insetDepth + bleed, bh);

  // Soft diagonal optical glass sheen
  const sheen = ctx.createLinearGradient(sx, sy, sx + sw * 0.85, sy + sh * 0.9);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.03)');
  ctx.fillStyle = sheen;
  ctx.fillRect(bx, by, bw, bh);
  ctx.restore();

  // ==================== LAYER 4: CAMERA BACKPLATE FOREGROUND ====================
  if (deviceImg) {
    ctx.save();
    if (highQuality) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
      ctx.shadowBlur = Math.max(10, layout.canvasW * 0.018);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(5, layout.canvasW * 0.009);
    }
    if (layout.rotated90CW) {
      ctx.translate(dx + dw * 0.5, dy + dh * 0.5);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(deviceImg, -dh * 0.5, -dw * 0.5, dh, dw);
    } else {
      ctx.drawImage(deviceImg, dx, dy, dw, dh);
    }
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
    img.onload = () => {
      if (typeof img.decode === 'function') {
        void img
          .decode()
          .catch(() => undefined)
          .finally(() => resolve(img));
      } else {
        resolve(img);
      }
    };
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
  const { photoSrc, device, state, exportWidth, quality = 0.92 } = options;
  const [photoImg, deviceImg] = await Promise.all([
    loadHtmlImage(photoSrc, false),
    loadHtmlImage(device.imageSrc, true),
  ]);

  const srcW = photoImg.naturalWidth || photoImg.width || 1200;
  const srcH = photoImg.naturalHeight || photoImg.height || 900;
  const targetWidth = exportWidth ?? (isPortraitPhoto(srcW, srcH) ? 2160 : 1440);

  const offCanvas = document.createElement('canvas');
  try {
    const layout = renderViewfinderPoster({
      canvas: offCanvas,
      canvasW: targetWidth,
      photoImg,
      deviceImg,
      device,
      state,
      highQuality: true,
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
