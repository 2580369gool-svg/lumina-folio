import fs from 'node:fs';
import path from 'node:path';

/**
 * Icon & Splash Asset Integrity Gate (zero-dependency for CI & local builds).
 *
 * All Android Adaptive/Legacy launcher icons, Android 12+ cold splash logo,
 * legacy splash screens, and Web favicon are pre-rendered at high quality from
 * `assets/icon-master.jpeg` via:
 *   python scripts/render-icons-from-master.py
 *
 * This script verifies that every required asset is present, valid PNG, and
 * wired correctly in `mipmap-anydpi-v26/ic_launcher.xml` so CI never clobbers
 * the master artwork with placeholder graphics.
 */

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngDimensions(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing icon asset: ${filePath}`);
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error(`Invalid PNG header: ${filePath}`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function assertPngSize(filePath, expectedW, expectedH) {
  const { width, height } = readPngDimensions(filePath);
  if (width !== expectedW || height !== expectedH) {
    throw new Error(
      `Unexpected PNG size for ${filePath}: got ${width}x${height}, expected ${expectedW}x${expectedH}`
    );
  }
}

const masterPath = path.resolve('assets/icon-master.jpeg');
if (!fs.existsSync(masterPath)) {
  throw new Error(`Missing master icon source: ${masterPath}`);
}

const resRoot = path.resolve('android/app/src/main/res');
const mipmaps = [
  ['mipmap-mdpi', 48, 108],
  ['mipmap-hdpi', 72, 162],
  ['mipmap-xhdpi', 96, 216],
  ['mipmap-xxhdpi', 144, 324],
  ['mipmap-xxxhdpi', 192, 432],
];

for (const [dir, legacyPx, adaptivePx] of mipmaps) {
  const fullDir = path.join(resRoot, dir);
  assertPngSize(path.join(fullDir, 'ic_launcher.png'), legacyPx, legacyPx);
  assertPngSize(path.join(fullDir, 'ic_launcher_round.png'), legacyPx, legacyPx);
  assertPngSize(path.join(fullDir, 'ic_launcher_background.png'), adaptivePx, adaptivePx);
  assertPngSize(path.join(fullDir, 'ic_launcher_foreground.png'), adaptivePx, adaptivePx);
}

// Verify Android 12+ SplashScreen icon & Web favicon
assertPngSize(path.join(resRoot, 'drawable-nodpi/ic_splash_logo.png'), 576, 576);
assertPngSize(path.resolve('public/app-icon.png'), 512, 512);

// Guard adaptive icon XML wiring against regression back to legacy vector or flat background
for (const xmlName of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  const xmlPath = path.join(resRoot, 'mipmap-anydpi-v26', xmlName);
  const xml = fs.readFileSync(xmlPath, 'utf8');
  if (!xml.includes('@mipmap/ic_launcher_background')) {
    throw new Error(`${xmlPath} must reference @mipmap/ic_launcher_background`);
  }
  if (!xml.includes('@mipmap/ic_launcher_foreground')) {
    throw new Error(`${xmlPath} must reference @mipmap/ic_launcher_foreground`);
  }
}

console.log('Verified all Lumina Folio master-rendered launcher, adaptive, splash, and web icons.');
