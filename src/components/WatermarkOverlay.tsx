import type { CSSProperties } from 'react';
import { buildWatermarkCaption } from '../media/watermark-renderer';
import type { ExifMeta, WatermarkPreset } from '../types/library';

export function watermarkBarHeight(preset: WatermarkPreset, mediaW: number, mediaH: number): number {
  if (preset.templateId !== 'master-bar') return 0;
  const scale = Math.max(0.7, Math.min(1.6, preset.fontScale || 1));
  return Math.round(Math.max(mediaW, mediaH) * 0.095 * scale);
}

interface BarProps {
  preset: WatermarkPreset;
  exif: ExifMeta;
  width: number;
  height: number;
}

/** Screen preview of the "master-bar" template; mirrors renderWatermarkedBlob geometry. */
export function WatermarkBar({ preset, exif, width, height }: BarProps) {
  const caption = buildWatermarkCaption(exif, preset);
  const isDark = preset.barTheme === 'dark';
  const titlePx = Math.max(7, Math.round(height * 0.2));
  const subPx = Math.max(6.5, Math.round(height * 0.165));
  const pad = Math.max(8, Math.round(width * 0.038));
  return (
    <div
      className="wm-bar"
      style={{
        width,
        height,
        padding: `0 ${pad}px`,
        background: isDark ? '#0b0c10' : '#fbfaf8',
        color: isDark ? '#f8fafc' : '#111827',
        opacity: Math.max(0.2, Math.min(1, preset.opacity)),
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(titlePx * 0.45), minWidth: 0, flex: '1 1 38%' }}>
        <span className="wm-dot" style={{ width: Math.max(3, titlePx * 0.4), height: Math.max(3, titlePx * 0.4) }} />
        <span
          style={{
            fontWeight: 600,
            fontSize: titlePx,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {caption.primaryLine}
        </span>
      </div>
      <span
        style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: subPx,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          opacity: 0.76,
          flexShrink: 1,
          maxWidth: '60%',
          textAlign: 'right',
        }}
      >
        {[caption.exifLine, caption.dateLine].filter(Boolean).join(' · ')}
      </span>
    </div>
  );
}

interface FloatProps {
  preset: WatermarkPreset;
  exif: ExifMeta;
  mediaW: number;
  mediaH: number;
}

/** Screen preview of liquid-badge / film-timestamp / corner-sign templates. */
export function WatermarkFloating({ preset, exif, mediaW, mediaH }: FloatProps) {
  if (preset.templateId === 'master-bar') return null;
  const caption = buildWatermarkCaption(exif, preset);
  const refEdge = Math.max(mediaW, mediaH);
  const scale = Math.max(0.7, Math.min(1.6, preset.fontScale || 1));
  const mainPx = Math.max(8, Math.round(refEdge * 0.024 * scale));
  const subPx = Math.max(7, Math.round(refEdge * 0.019 * scale));
  const margin = Math.round(refEdge * 0.032);

  const pos: CSSProperties = { bottom: margin, opacity: Math.max(0.2, Math.min(1, preset.opacity)) };
  if (preset.position === 'bottom-left') pos.left = margin;
  else if (preset.position === 'bottom-center') {
    pos.left = '50%';
    pos.transform = 'translateX(-50%)';
  } else pos.right = margin;

  if (preset.templateId === 'liquid-badge') {
    const line2 = [caption.exifLine, caption.dateLine].filter(Boolean).join(' · ');
    return (
      <div
        className="wm-float wm-liquid"
        style={{ ...pos, padding: `${Math.round(mainPx * 0.6)}px ${Math.round(mainPx * 1.1)}px`, borderRadius: mainPx * 1.4 }}
      >
        <div style={{ fontSize: mainPx, fontWeight: 600, whiteSpace: 'nowrap' }}>{caption.primaryLine}</div>
        {line2 && (
          <div
            style={{
              fontSize: subPx,
              fontFamily: "'JetBrains Mono', monospace",
              color: 'rgba(253, 230, 138, 0.92)',
              whiteSpace: 'nowrap',
              marginTop: 2,
            }}
          >
            {line2}
          </div>
        )}
      </div>
    );
  }

  if (preset.templateId === 'film-timestamp') {
    const text = [caption.dateLine, caption.exifLine, preset.customSignature?.trim()].filter(Boolean).join('   ');
    return (
      <div className="wm-float wm-film" style={{ ...pos, fontSize: Math.round(mainPx * 1.05) }}>
        {text}
      </div>
    );
  }

  const text = [caption.primaryLine, caption.exifLine].filter(Boolean).join(' · ');
  return (
    <div className="wm-float wm-corner" style={{ ...pos, fontSize: mainPx }}>
      {text}
    </div>
  );
}
