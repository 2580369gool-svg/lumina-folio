import { memo, useEffect, useRef, useState } from 'react';

interface AmbientBackdropProps {
  palette: [string, string, string];
  intensity?: number;
  local?: boolean;
}

function buildAmbientGradient(palette: [string, string, string], intensity: number): string {
  const [a, b, c] = palette;
  const alphaA = Math.round(Math.min(1, 0.34 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');
  const alphaB = Math.round(Math.min(1, 0.26 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');
  const alphaC = Math.round(Math.min(1, 0.18 * intensity) * 255)
    .toString(16)
    .padStart(2, '0');

  return `
    radial-gradient(circle at 18% 14%, ${a}${alphaA} 0%, transparent 56%),
    radial-gradient(circle at 84% 82%, ${b}${alphaB} 0%, transparent 58%),
    radial-gradient(circle at 50% 46%, ${c}${alphaC} 0%, transparent 62%)
  `;
}

/**
 * Dual-layer opacity crossfade ambient radial gradient.
 * Zero extra blur filters or SVG turbulence so Chromium stays well within GPU tile memory limits
 * while delivering smooth fade transitions whenever switching photos.
 */
export const AmbientBackdrop = memo(function AmbientBackdrop({ palette, intensity = 1, local = false }: AmbientBackdropProps) {
  const key = `${palette[0]}-${palette[1]}-${palette[2]}-${intensity}`;
  const [layers, setLayers] = useState<{
    base: string;
    overlay: string | null;
    overlayVisible: boolean;
  }>(() => ({
    base: buildAmbientGradient(palette, intensity),
    overlay: null,
    overlayVisible: false,
  }));

  const prevKeyRef = useRef(key);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevKeyRef.current === key) return;
    prevKeyRef.current = key;
    const nextBg = buildAmbientGradient(palette, intensity);

    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
    }

    setLayers((prev) => ({
      base: prev.overlay && prev.overlayVisible ? prev.overlay : prev.base,
      overlay: nextBg,
      overlayVisible: false,
    }));

    const triggerFade = () => {
      setLayers((prev) => (prev.overlay === nextBg ? { ...prev, overlayVisible: true } : prev));
      fadeTimerRef.current = setTimeout(() => {
        setLayers((prev) =>
          prev.overlay === nextBg ? { base: nextBg, overlay: null, overlayVisible: false } : prev
        );
      }, 560);
    };

    if (typeof requestAnimationFrame === 'function') {
      rafRef.current = requestAnimationFrame(triggerFade);
    } else {
      triggerFade();
    }

    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [key, palette, intensity]);

  return (
    <div aria-hidden className={`ambient-root${local ? ' is-local' : ''}`}>
      <div className="ambient-theme-dark" />
      <div className="ambient-theme-light" />
      <div className="ambient-layer" style={{ background: layers.base, opacity: 1 }} />
      {layers.overlay && (
        <div
          className="ambient-layer"
          style={{
            background: layers.overlay,
            opacity: layers.overlayVisible ? 1 : 0,
            transition: 'opacity 0.55s ease',
          }}
        />
      )}
    </div>
  );
});
