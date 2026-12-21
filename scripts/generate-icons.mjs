import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Zero-dependency pure Node PNG generator for dark obsidian splash & fallback mipmap icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderAperturePng(width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.28;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Deep obsidian base #06070B
      let r = 6;
      let g = 7;
      let b = 11;
      const a = 255;

      // Subtle warm golden & sky ambient glow
      const glow = Math.max(0, 1 - dist / (radius * 2.1));
      r += Math.round(glow * glow * 34);
      g += Math.round(glow * glow * 22);
      b += Math.round(glow * glow * 18);

      // Outer Liquid Glass ring
      const outerDiff = Math.abs(dist - radius);
      if (outerDiff < Math.max(1.6, radius * 0.06)) {
        const t = 1 - outerDiff / Math.max(1.6, radius * 0.06);
        r = Math.min(255, Math.round(r * (1 - t) + 253 * t));
        g = Math.min(255, Math.round(g * (1 - t) + 230 * t));
        b = Math.min(255, Math.round(b * (1 - t) + 168 * t));
      }

      // Inner Golden Aperture ring
      const innerR = radius * 0.64;
      const innerDiff = Math.abs(dist - innerR);
      if (innerDiff < Math.max(1.8, radius * 0.08)) {
        const t = 1 - innerDiff / Math.max(1.8, radius * 0.08);
        r = Math.min(255, Math.round(r * (1 - t) + 245 * t));
        g = Math.min(255, Math.round(g * (1 - t) + 158 * t));
        b = Math.min(255, Math.round(b * (1 - t) + 24 * t));
      }

      // Specular highlight dot
      const hlDist = Math.hypot(dx + radius * 0.22, dy + radius * 0.22);
      if (hlDist < radius * 0.14) {
        const t = 1 - hlDist / (radius * 0.14);
        r = Math.min(255, Math.round(r + 220 * t));
        g = Math.min(255, Math.round(g + 225 * t));
        b = Math.min(255, Math.round(b + 235 * t));
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const resRoot = path.resolve('android/app/src/main/res');
const mipmaps = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];

for (const [dir, size] of mipmaps) {
  const fullDir = path.join(resRoot, dir);
  if (!fs.existsSync(fullDir)) continue;
  const png = renderAperturePng(size, size);
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
    fs.writeFileSync(path.join(fullDir, name), png);
  }
}

// Replace blinding white Capacitor default splash screens with darkroom obsidian splash
const splashPng = renderAperturePng(480, 480);
for (const entry of fs.readdirSync(resRoot)) {
  if (entry.startsWith('drawable')) {
    const sp = path.join(resRoot, entry, 'splash.png');
    if (fs.existsSync(sp)) {
      fs.writeFileSync(sp, splashPng);
    }
  }
}

console.log('Generated Dark Obsidian Liquid Glass icons and splash assets.');
