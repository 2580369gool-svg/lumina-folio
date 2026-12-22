/**
 * Non-destructive OPPO / ColorOS / Android Motion Photo & paired Live Photo extractor.
 * Extracts embedded MP4 video streams from single-file JPEG/HEIC XMP metadata while leaving
 * the archived 1:1 original file bytes 100% untouched.
 */

export interface ExtractedMotionVideo {
  videoBytes: Uint8Array;
  mimeType: string;
  offset: number;
}

function hasIsoBmffFtyp(bytes: Uint8Array, offset: number): boolean {
  if (offset <= 0 || offset + 12 > bytes.byteLength) return false;
  // ISO BMFF box header: [4-byte big-endian box size][4-byte 'ftyp' type]
  const boxSize =
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3];
  if (boxSize < 12 || boxSize > 128) return false;
  return (
    bytes[offset + 4] === 0x66 && // 'f'
    bytes[offset + 5] === 0x74 && // 't'
    bytes[offset + 6] === 0x79 && // 'y'
    bytes[offset + 7] === 0x70 // 'p'
  );
}

export function extractMotionPhotoVideo(bytes: Uint8Array): ExtractedMotionVideo | null {
  if (!bytes || bytes.byteLength < 32) return null;

  // Scan the leading 256 KB header where JPEG APP1 / HEIC XMP metadata resides
  const headerLen = Math.min(bytes.byteLength, 256 * 1024);
  const headerText = new TextDecoder('latin1').decode(bytes.subarray(0, headerLen));

  const candidateLengths: number[] = [];

  // Format 1: GCamera:MicroVideoOffset="12345" or <GCamera:MicroVideoOffset>12345</GCamera:MicroVideoOffset>
  const microAttr = /MicroVideoOffset\s*=\s*["'](\d+)["']/i.exec(headerText);
  if (microAttr) candidateLengths.push(Number(microAttr[1]));
  const microTag = /<[^:>]*:?MicroVideoOffset>\s*(\d+)\s*</i.exec(headerText);
  if (microTag) candidateLengths.push(Number(microTag[1]));

  // Format 2: Android 14~17 / ColorOS 17 Camera V2 Container:Item with Semantic="MotionPhoto" & Item:Length="..."
  const itemBlockRegex = /<(?:Container:Item|rdf:li|Item)\b[^>]*>/gi;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = itemBlockRegex.exec(headerText)) !== null) {
    const tag = blockMatch[0];
    if (/Semantic\s*=\s*["']MotionPhoto["']/i.test(tag)) {
      const lenMatch = /Length\s*=\s*["'](\d+)["']/i.exec(tag);
      if (lenMatch) candidateLengths.push(Number(lenMatch[1]));
    }
  }

  for (const tailLen of candidateLengths) {
    if (!Number.isFinite(tailLen) || tailLen < 16 || tailLen >= bytes.byteLength) continue;
    const offset = bytes.byteLength - tailLen;
    if (hasIsoBmffFtyp(bytes, offset)) {
      const copy = new Uint8Array(tailLen);
      copy.set(bytes.subarray(offset));
      return {
        videoBytes: copy,
        mimeType: 'video/mp4',
        offset,
      };
    }
  }

  // Fallback scan only if XMP explicitly declares MotionPhoto="1" or MicroVideo="1" or OplusLivePhoto
  if (/(?:MotionPhoto|MicroVideo)\s*=\s*["']1["']/i.test(headerText) || /MotionPhoto/i.test(headerText)) {
    const maxTail = Math.min(bytes.byteLength - 4, 20 * 1024 * 1024);
    const startSearch = Math.max(4, bytes.byteLength - maxTail);
    for (let pos = bytes.byteLength - 16; pos >= startSearch; pos--) {
      if (
        bytes[pos + 4] === 0x66 &&
        bytes[pos + 5] === 0x74 &&
        bytes[pos + 6] === 0x79 &&
        bytes[pos + 7] === 0x70 &&
        hasIsoBmffFtyp(bytes, pos)
      ) {
        const tailLen = bytes.byteLength - pos;
        const copy = new Uint8Array(tailLen);
        copy.set(bytes.subarray(pos));
        return {
          videoBytes: copy,
          mimeType: 'video/mp4',
          offset: pos,
        };
      }
    }
  }

  return null;
}

function isVideoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  return /\.(mp4|mov|m4v)$/i.test(file.name);
}

function getNormalizedStem(name: string): string {
  return name
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .trim()
    .toLowerCase();
}

export function pairLivePhotoBatch(files: File[]): Array<{ imageFile: File; videoFile?: File }> {
  const images: File[] = [];
  const videosByStem = new Map<string, File>();

  for (const f of files) {
    if (isVideoFile(f)) {
      const stem = getNormalizedStem(f.name);
      if (stem && !videosByStem.has(stem)) {
        videosByStem.set(stem, f);
      }
    } else {
      images.push(f);
    }
  }

  return images.map((imageFile) => {
    const stem = getNormalizedStem(imageFile.name);
    const videoFile = stem ? videosByStem.get(stem) : undefined;
    return videoFile ? { imageFile, videoFile } : { imageFile };
  });
}
