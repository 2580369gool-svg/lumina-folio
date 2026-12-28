import type { ExifMeta } from '../types/library';

export interface DeviceScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CameraDeviceSpec {
  id: string;
  name: string;
  brand: string;
  category: string;
  exifKeywords: string[];
  imageSrc: string;
  width: number;
  height: number;
  cornerRadiusRatio: number;
  screenRect: DeviceScreenRect;
}

export const CAMERA_DEVICES: CameraDeviceSpec[] = [
  {
    id: 'canon-eos-r6-mark-iii',
    name: 'Canon EOS R6 Mark III',
    brand: 'Canon',
    category: '全画幅微单',
    exifKeywords: ['eos r6 mark iii', 'r6 mark iii', 'r6m3', 'r6 iii', 'eos r6', 'eos r5', 'canon'],
    imageSrc: './devices/canon-eos-r6-mark-iii.webp',
    width: 1200,
    height: 895,
    cornerRadiusRatio: 0.0023,
    screenRect: {
      x: 0.1442,
      y: 0.4768,
      w: 0.4404,
      h: 0.3918,
    },
  },
  {
    id: 'fujifilm-x-t6',
    name: 'FUJIFILM X-T6',
    brand: 'FUJIFILM',
    category: 'APS-C 复古微单',
    exifKeywords: ['x-t6', 'xt6', 'x-t5', 'x-t4', 'x-t3', 'x-h2', 'x100', 'fujifilm', 'fuji'],
    imageSrc: './devices/fujifilm-x-t6.webp',
    width: 1200,
    height: 810,
    cornerRadiusRatio: 0.0023,
    screenRect: {
      x: 0.1654,
      y: 0.4501,
      w: 0.4423,
      h: 0.4416,
    },
  },
  {
    id: 'hasselblad-x2d-ii-100c',
    name: 'Hasselblad X2D II 100C',
    brand: 'Hasselblad',
    category: '中画幅无反',
    exifKeywords: ['x2d ii', 'x2d 100c', 'x2d', 'x1d', '907x', 'hasselblad'],
    imageSrc: './devices/hasselblad-x2d-ii-100c.webp',
    width: 1200,
    height: 882,
    cornerRadiusRatio: 0.0023,
    screenRect: {
      x: 0.1019,
      y: 0.356,
      w: 0.4827,
      h: 0.4921,
    },
  },
  {
    id: 'nikon-z8',
    name: 'Nikon Z8',
    brand: 'Nikon',
    category: '全画幅旗舰',
    exifKeywords: ['nikon z 8', 'nikon z8', 'z 8', 'z8', 'z9', 'z 9', 'z6', 'z7', 'zf', 'nikon'],
    imageSrc: './devices/nikon-z8.webp',
    width: 1200,
    height: 942,
    cornerRadiusRatio: 0.0023,
    screenRect: {
      x: 0.1577,
      y: 0.4951,
      w: 0.4173,
      h: 0.3529,
    },
  },
  {
    id: 'ricoh-gr-iiix',
    name: 'Ricoh GR IIIx',
    brand: 'RICOH',
    category: '便携街拍机',
    exifKeywords: ['gr iiix', 'gr3x', 'gr iii', 'gr3', 'gr ii', 'ricoh'],
    imageSrc: './devices/ricoh-gr-iiix.webp',
    width: 1200,
    height: 720,
    cornerRadiusRatio: 0.0019,
    screenRect: {
      x: 0.0712,
      y: 0.2821,
      w: 0.5596,
      h: 0.5994,
    },
  },
  {
    id: 'dji-osmo-pocket-3',
    name: 'DJI Osmo Pocket 3',
    brand: 'DJI',
    category: '掌上云台相机',
    exifKeywords: ['osmo pocket 3', 'pocket 3', 'op3', 'osmo pocket', 'osmo', 'dji'],
    imageSrc: './devices/dji-osmo-pocket-3.webp',
    width: 346,
    height: 1200,
    cornerRadiusRatio: 0.0144,
    screenRect: {
      x: 0.1633,
      y: 0.3654,
      w: 0.6667,
      h: 0.3356,
    },
  },
];

export function getCameraDeviceById(id: string): CameraDeviceSpec {
  return CAMERA_DEVICES.find((d) => d.id === id) ?? CAMERA_DEVICES[0];
}

/**
 * Matches the best camera backplate from EXIF make + model.
 * Longer (more specific) keywords score higher than generic brand matches.
 */
export function matchCameraDeviceByExif(exif?: ExifMeta): {
  device: CameraDeviceSpec;
  matched: boolean;
} {
  const haystack = `${exif?.make ?? ''} ${exif?.model ?? ''}`.trim().toLowerCase();
  if (!haystack) {
    return { device: CAMERA_DEVICES[0], matched: false };
  }

  let bestDevice: CameraDeviceSpec | null = null;
  let bestScore = -1;

  for (const device of CAMERA_DEVICES) {
    for (const kw of device.exifKeywords) {
      const normalized = kw.toLowerCase();
      if (haystack.includes(normalized)) {
        const score = normalized.length;
        if (score > bestScore) {
          bestScore = score;
          bestDevice = device;
        }
      }
    }
  }

  if (bestDevice) {
    return { device: bestDevice, matched: true };
  }
  return { device: CAMERA_DEVICES[0], matched: false };
}

export function pickRandomCameraDevice(excludeId?: string): CameraDeviceSpec {
  const pool =
    excludeId && CAMERA_DEVICES.length > 1
      ? CAMERA_DEVICES.filter((d) => d.id !== excludeId)
      : CAMERA_DEVICES;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx] ?? CAMERA_DEVICES[0];
}
