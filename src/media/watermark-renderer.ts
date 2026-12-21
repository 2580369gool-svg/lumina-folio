import { formatFocalLengthLabel } from './exif-palette';
import type { ExifMeta, WatermarkPreset } from '../types/library';

export const MAX_EXPORT_CANVAS_EDGE = 12288;

export function getExportExtensionForMime(mimeType: string): 'png' | 'jpg' {
  return mimeType === 'image/png' ? 'png' : 'jpg';
}

export interface WatermarkCaption {
  primaryLine: string;
  exifLine: string;
  dateLine: string;
}

export interface WatermarkLayout {
  canvasWidth: number;
  canvasHeight: number;
  barHeight: number;
  photoDrawRect: { x: number; y: number; w: number; h: number };
}

function formatDateStamp(ts?: number): string {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

export function buildWatermarkCaption(exif: ExifMeta, preset: WatermarkPreset): WatermarkCaption {
  const modelPart =
    preset.showCameraModel && (exif.model || exif.make)
      ? [exif.make, exif.model]
          .filter(Boolean)
          .join(' ')
          .replace(/^(\S+)\s+\1/i, '$1')
      : '';

  const primaryLine = [preset.customSignature?.trim(), modelPart].filter(Boolean).join('  |  ') || 'LUMINA FOLIO';

  const paramTokens: string[] = [];
  if (preset.showExifParams) {
    const fl = formatFocalLengthLabel(exif.focalLengthEquivalent ?? exif.focalLength);
    if (fl) paramTokens.push(fl);
    if (typeof exif.fNumber === 'number' && Number.isFinite(exif.fNumber)) {
      paramTokens.push(`f/${exif.fNumber}`);
    }
    if (exif.exposureTime) paramTokens.push(exif.exposureTime);
    if (typeof exif.iso === 'number' && Number.isFinite(exif.iso)) {
      paramTokens.push(`ISO ${exif.iso}`);
    }
  }

  const dateLine = preset.showDate ? formatDateStamp(exif.capturedAt) : '';

  return {
    primaryLine,
    exifLine: paramTokens.join(' · '),
    dateLine,
  };
}

export function computeWatermarkedCanvasSize(
  srcWidth: number,
  srcHeight: number,
  preset: WatermarkPreset,
  orientation = 1
): WatermarkLayout {
  const swap = orientation >= 5 && orientation <= 8;
  let w = Math.max(1, Math.round(swap ? srcHeight : srcWidth));
  let h = Math.max(1, Math.round(swap ? srcWidth : srcHeight));

  if (preset.templateId === 'master-bar') {
    const scale = Math.max(0.7, Math.min(1.6, preset.fontScale || 1));
    let barHeight = Math.round(Math.max(w, h) * 0.095 * scale);
    const totalMax = Math.max(w, h + barHeight);
    if (totalMax > MAX_EXPORT_CANVAS_EDGE) {
      const clampRatio = MAX_EXPORT_CANVAS_EDGE / totalMax;
      w = Math.max(1, Math.round(w * clampRatio));
      h = Math.max(1, Math.round(h * clampRatio));
      barHeight = Math.max(1, Math.min(MAX_EXPORT_CANVAS_EDGE - h, Math.round(barHeight * clampRatio)));
    }
    return {
      canvasWidth: w,
      canvasHeight: h + barHeight,
      barHeight,
      photoDrawRect: { x: 0, y: 0, w, h },
    };
  }

  const maxEdge = Math.max(w, h);
  if (maxEdge > MAX_EXPORT_CANVAS_EDGE) {
    const ratio = MAX_EXPORT_CANVAS_EDGE / maxEdge;
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  return {
    canvasWidth: w,
    canvasHeight: h,
    barHeight: 0,
    photoDrawRect: { x: 0, y: 0, w, h },
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export async function renderWatermarkedBlob(
  originalBytes: Uint8Array,
  mimeType: string,
  exif: ExifMeta,
  preset: WatermarkPreset,
  _orientation = 1
): Promise<{ blob: Blob; width: number; height: number }> {
  const srcBlob = new Blob(
    [originalBytes.buffer.slice(originalBytes.byteOffset, originalBytes.byteOffset + originalBytes.byteLength) as ArrayBuffer],
    { type: mimeType || 'image/jpeg' }
  );

  let source: ImageBitmap | HTMLImageElement;
  let naturalW: number;
  let naturalH: number;
  let revokeUrl: string | null = null;

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(srcBlob, { imageOrientation: 'from-image' });
    source = bmp;
    naturalW = bmp.width;
    naturalH = bmp.height;
  } else {
    revokeUrl = URL.createObjectURL(srcBlob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode original image for watermark'));
      el.src = revokeUrl!;
    });
    source = img;
    naturalW = img.naturalWidth;
    naturalH = img.naturalHeight;
  }

  try {
    // Source dimensions from browser decoder already reflect EXIF orientation
    const layout = computeWatermarkedCanvasSize(naturalW, naturalH, preset, 1);
    const canvas = document.createElement('canvas');
    canvas.width = layout.canvasWidth;
    canvas.height = layout.canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: srcBlob, width: naturalW, height: naturalH };
    }

    const caption = buildWatermarkCaption(exif, preset);
    const refEdge = Math.max(layout.photoDrawRect.w, layout.photoDrawRect.h);
    const fontScale = Math.max(0.7, Math.min(1.6, preset.fontScale || 1));

    // Draw 100% original resolution photo first
    if (preset.templateId === 'master-bar') {
      const isDark = preset.barTheme === 'dark';
      ctx.fillStyle = isDark ? '#0b0c10' : '#fbfaf8';
      ctx.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);
      ctx.drawImage(source, 0, 0, layout.photoDrawRect.w, layout.photoDrawRect.h);

      const padX = Math.round(layout.canvasWidth * 0.042);
      const centerY = layout.photoDrawRect.h + layout.barHeight / 2;
      const rightSummary = [caption.exifLine, caption.dateLine].filter(Boolean).join('  ');

      let titleSize = Math.max(16, Math.round(layout.barHeight * 0.22));
      let subSize = Math.max(12, Math.round(layout.barHeight * 0.175));
      const dotOffset = Math.round(titleSize * 0.85);
      const availWidth = layout.canvasWidth - padX * 2 - dotOffset - 24;

      ctx.save();
      ctx.globalAlpha = Math.max(0.2, Math.min(1, preset.opacity));

      // Auto-shrink font size if combined left + right text exceeds available bar width
      ctx.font = `600 ${titleSize}px "SF Pro Display", "Segoe UI", system-ui, sans-serif`;
      const leftW = ctx.measureText(caption.primaryLine).width;
      ctx.font = `500 ${subSize}px "SF Mono", Consolas, monospace`;
      const rightW = rightSummary ? ctx.measureText(rightSummary).width : 0;
      if (leftW + rightW > availWidth && leftW + rightW > 0) {
        const fitScale = Math.max(0.58, availWidth / (leftW + rightW));
        titleSize = Math.max(12, Math.round(titleSize * fitScale));
        subSize = Math.max(10, Math.round(subSize * fitScale));
      }

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(padX, centerY, Math.max(4, Math.round(titleSize * 0.22)), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isDark ? '#f8fafc' : '#111827';
      ctx.font = `600 ${titleSize}px "SF Pro Display", "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const maxLeftW = rightSummary ? Math.round(availWidth * 0.44) : availWidth;
      ctx.fillText(caption.primaryLine, padX + Math.round(titleSize * 0.8), centerY, maxLeftW);

      if (rightSummary) {
        ctx.fillStyle = isDark ? 'rgba(248,250,252,0.75)' : 'rgba(17,24,39,0.72)';
        ctx.font = `500 ${subSize}px "SF Mono", Consolas, monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(rightSummary, layout.canvasWidth - padX, centerY, Math.round(availWidth * 0.54));
      }
      ctx.restore();
    } else {
      ctx.drawImage(source, 0, 0, layout.photoDrawRect.w, layout.photoDrawRect.h);
      ctx.save();
      ctx.globalAlpha = Math.max(0.2, Math.min(1, preset.opacity));

      const margin = Math.round(refEdge * 0.032);
      const mainFontPx = Math.max(16, Math.round(refEdge * 0.018 * fontScale));
      const subFontPx = Math.max(13, Math.round(refEdge * 0.014 * fontScale));

      if (preset.templateId === 'liquid-badge') {
        const line1 = caption.primaryLine;
        const line2 = [caption.exifLine, caption.dateLine].filter(Boolean).join(' · ');
        ctx.font = `600 ${mainFontPx}px system-ui, sans-serif`;
        const w1 = ctx.measureText(line1).width;
        ctx.font = `500 ${subFontPx}px monospace`;
        const w2 = line2 ? ctx.measureText(line2).width : 0;

        const padH = Math.round(mainFontPx * 1.15);
        const padV = Math.round(mainFontPx * 0.72);
        const boxW = Math.round(Math.max(w1, w2) + padH * 2);
        const boxH = Math.round(line2 ? mainFontPx + subFontPx + padV * 2.3 : mainFontPx + padV * 2);

        let boxX = layout.canvasWidth - boxW - margin;
        if (preset.position === 'bottom-left') boxX = margin;
        if (preset.position === 'bottom-center') boxX = Math.round((layout.canvasWidth - boxW) / 2);
        const boxY = layout.canvasHeight - boxH - margin;

        drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(boxH * 0.36));
        const grad = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH);
        grad.addColorStop(0, 'rgba(20, 24, 34, 0.72)');
        grad.addColorStop(1, 'rgba(10, 12, 18, 0.56)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = Math.max(1, Math.round(refEdge * 0.0012));
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.font = `600 ${mainFontPx}px system-ui, sans-serif`;
        ctx.fillText(line1, boxX + padH, boxY + padV);

        if (line2) {
          ctx.fillStyle = 'rgba(253, 230, 138, 0.92)';
          ctx.font = `500 ${subFontPx}px monospace`;
          ctx.fillText(line2, boxX + padH, boxY + padV + Math.round(mainFontPx * 1.32));
        }
      } else if (preset.templateId === 'film-timestamp') {
        const stampText = [
          caption.dateLine,
          caption.exifLine,
          preset.customSignature?.trim(),
        ]
          .filter(Boolean)
          .join('   ');
        ctx.font = `700 ${Math.round(mainFontPx * 1.08)}px "Courier New", Consolas, monospace`;
        ctx.shadowColor = 'rgba(234, 88, 12, 0.78)';
        ctx.shadowBlur = Math.round(mainFontPx * 0.45);
        ctx.fillStyle = '#fb923c';
        ctx.textBaseline = 'bottom';
        if (preset.position === 'bottom-left') {
          ctx.textAlign = 'left';
          ctx.fillText(stampText, margin, layout.canvasHeight - margin);
        } else if (preset.position === 'bottom-center') {
          ctx.textAlign = 'center';
          ctx.fillText(stampText, layout.canvasWidth / 2, layout.canvasHeight - margin);
        } else {
          ctx.textAlign = 'right';
          ctx.fillText(stampText, layout.canvasWidth - margin, layout.canvasHeight - margin);
        }
      } else {
        // corner-sign
        const signText = [caption.primaryLine, caption.exifLine].filter(Boolean).join(' · ');
        ctx.font = `500 ${mainFontPx}px Georgia, "Songti SC", serif`;
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = Math.round(mainFontPx * 0.35);
        ctx.fillStyle = '#f8fafc';
        ctx.textBaseline = 'bottom';
        if (preset.position === 'bottom-left') {
          ctx.textAlign = 'left';
          ctx.fillText(signText, margin, layout.canvasHeight - margin);
        } else if (preset.position === 'bottom-center') {
          ctx.textAlign = 'center';
          ctx.fillText(signText, layout.canvasWidth / 2, layout.canvasHeight - margin);
        } else {
          ctx.textAlign = 'right';
          ctx.fillText(signText, layout.canvasWidth - margin, layout.canvasHeight - margin);
        }
      }
      ctx.restore();
    }

    const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (!b) {
            reject(new Error('水印画布合成失败（超出设备显存上限）'));
            return;
          }
          resolve(b);
        },
        outMime,
        0.96
      );
    });
    return {
      blob: outBlob,
      width: layout.canvasWidth,
      height: layout.canvasHeight,
    };
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    if ('close' in source && typeof source.close === 'function') {
      source.close();
    }
  }
}

