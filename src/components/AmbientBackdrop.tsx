interface AmbientBackdropProps {
  palette: [string, string, string];
  intensity?: number;
  local?: boolean;
}

export function AmbientBackdrop({ palette, intensity = 1, local = false }: AmbientBackdropProps) {
  const [a, b, c] = palette;
  return (
    <div aria-hidden className={`ambient-root${local ? ' is-local' : ''}`}>
      <div className="ambient-blob ambient-blob-a" style={{ backgroundColor: a, opacity: 0.4 * intensity }} />
      <div className="ambient-blob ambient-blob-b" style={{ backgroundColor: b, opacity: 0.3 * intensity }} />
      <div className="ambient-blob ambient-blob-c" style={{ backgroundColor: c, opacity: 0.22 * intensity }} />
      <div className="ambient-vignette" />
      <div className="ambient-grain" />
    </div>
  );
}
