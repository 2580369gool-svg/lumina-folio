interface AmbientBackdropProps {
  palette: [string, string, string];
  intensity?: number;
  local?: boolean;
}

/**
 * Single-surface hardware-friendly ambient radial gradient.
 * Avoids multi-layer oversized `filter: blur(70px)` textures and SVG `<feTurbulence>` so Chromium
 * never exceeds GPU tile memory limits and idles at 0% GPU on OPPO Find X9 Pro (120Hz ready).
 */
export function AmbientBackdrop({ palette, intensity = 1, local = false }: AmbientBackdropProps) {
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

  return (
    <div
      aria-hidden
      className={`ambient-root${local ? ' is-local' : ''}`}
      style={{
        background: `
          radial-gradient(circle at 18% 14%, ${a}${alphaA} 0%, transparent 56%),
          radial-gradient(circle at 84% 82%, ${b}${alphaB} 0%, transparent 58%),
          radial-gradient(circle at 50% 46%, ${c}${alphaC} 0%, transparent 62%),
          var(--bg-obsidian)
        `,
      }}
    />
  );
}
