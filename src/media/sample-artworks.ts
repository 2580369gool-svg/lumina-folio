import type { RawPhotoInput } from '../types/library';

function fallbackCanvasToBytes(w: number, h: number, colors: [string, string]): Promise<Uint8Array> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(w / 10));
    canvas.height = Math.max(16, Math.round(h / 10));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(1, colors[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          resolve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      },
      'image/jpeg',
      0.85
    );
  });
}

async function loadBundledSampleBytes(
  assetPath: string,
  fallbackW: number,
  fallbackH: number,
  fallbackColors: [string, string]
): Promise<Uint8Array> {
  const base = ((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/').replace(/\/?$/, '/');
  const url = `${base}${assetPath.replace(/^\/+/, '')}`;
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > 1024) {
          return new Uint8Array(buf);
        }
      }
    } catch {
      // Fallback for non-HTTP test environments
    }
  }
  return fallbackCanvasToBytes(fallbackW, fallbackH, fallbackColors);
}

export async function generateCuratedSampleArtworks(): Promise<RawPhotoInput[]> {
  const now = Date.now();
  const specs = [
    {
      assetPath: 'samples/sample-01.jpg',
      fileName: 'Lumina_Sample_DeepBlueBokeh.jpg',
      fallbackW: 2000,
      fallbackH: 1500,
      fallbackColors: ['#0284c7', '#0c4a6e'] as [string, string],
      exifOverride: {
        make: 'Lumina Archive',
        model: 'Digital Rangefinder',
        lensModel: '24mm f/2.0',
        focalLength: 24,
        focalLengthEquivalent: 24,
        fNumber: 2.0,
        exposureTime: '1/1000s',
        iso: 100,
        capturedAt: now - 86400000 * 12,
      },
      initialNote: {
        title: '深海浮光',
        locationText: '海湾潜点 · 午后晴空',
        content: '潜入微凉的湛蓝水面之下，阳光穿过波纹碎成一粒粒漂浮的光斑，整个世界瞬间安静下来。',
        fontFamily: 'serif-cn' as const,
        inkColor: '#BAE6FD' as const,
      },
    },
    {
      assetPath: 'samples/sample-02.jpg',
      fileName: 'Lumina_Sample_SummerRiceField.jpg',
      fallbackW: 2000,
      fallbackH: 1500,
      fallbackColors: ['#38bdf8', '#65a30d'] as [string, string],
      exifOverride: {
        make: 'Lumina Archive',
        model: 'Digital Rangefinder',
        lensModel: '35mm f/2.8',
        focalLength: 35,
        focalLengthEquivalent: 35,
        fNumber: 2.8,
        exposureTime: '1/1600s',
        iso: 64,
        capturedAt: now - 86400000 * 9,
      },
      initialNote: {
        title: '稻田与风筝',
        locationText: '盛夏田野 · 晴',
        content: '风掠过绿浪翻涌的稻田，一只自由的风筝悬在云朵之间，像是把整个夏天都系在了天上。',
        fontFamily: 'handwriting' as const,
        inkColor: '#FDE68A' as const,
      },
    },
    {
      assetPath: 'samples/sample-03.jpg',
      fileName: 'Lumina_Sample_ArcticWindow.jpg',
      fallbackW: 2000,
      fallbackH: 1499,
      fallbackColors: ['#1e3a8a', '#0f172a'] as [string, string],
      exifOverride: {
        make: 'Lumina Archive',
        model: 'Digital Rangefinder',
        lensModel: '40mm f/1.8',
        focalLength: 40,
        focalLengthEquivalent: 40,
        fNumber: 1.8,
        exposureTime: '1/125s',
        iso: 400,
        capturedAt: now - 86400000 * 6,
      },
      initialNote: {
        title: '窗外的极地暮色',
        locationText: '北境木屋 · 蓝调时刻',
        content: '窗框恰好把海冰与雪山装裱成一幅画，天际还留着最后一抹温柔的浅金。',
        fontFamily: 'serif-cn' as const,
        inkColor: '#FDBA74' as const,
      },
    },
    {
      assetPath: 'samples/sample-04.jpg',
      fileName: 'Lumina_Sample_SakuraBench.jpg',
      fallbackW: 2000,
      fallbackH: 1500,
      fallbackColors: ['#f9a8d4', '#93c5fd'] as [string, string],
      exifOverride: {
        make: 'Lumina Archive',
        model: 'Digital Rangefinder',
        lensModel: '50mm f/2.0',
        focalLength: 50,
        focalLengthEquivalent: 50,
        fNumber: 2.0,
        exposureTime: '1/800s',
        iso: 100,
        capturedAt: now - 86400000 * 3,
      },
      initialNote: {
        title: '春樱满枝时',
        locationText: '河堤樱林 · 四月微风',
        content: '整棵盛开的樱花像一场铺天盖地的粉雪，坐在木椅上相视一笑的瞬间，连时间都慢了半拍。',
        fontFamily: 'handwriting' as const,
        inkColor: '#F8FAFC' as const,
      },
    },
    {
      assetPath: 'samples/sample-05.jpg',
      fileName: 'Lumina_Sample_AlpineSummit.jpg',
      fallbackW: 1499,
      fallbackH: 2000,
      fallbackColors: ['#0369a1', '#e2e8f0'] as [string, string],
      exifOverride: {
        make: 'Lumina Archive',
        model: 'Digital Rangefinder',
        lensModel: '85mm f/2.8',
        focalLength: 85,
        focalLengthEquivalent: 85,
        fNumber: 2.8,
        exposureTime: '1/2000s',
        iso: 100,
        capturedAt: now - 86400000,
      },
      initialNote: {
        title: '向雪峰行进',
        locationText: '高海拔雪原 · 晴朗大风',
        content: '脚下是翻涌的吹雪，眼前是锋利如刃的蔚蓝雪峰，那一抹亮橙色是凛冬里最滚烫的勇气。',
        fontFamily: 'sans-modern' as const,
        inkColor: '#FDBA74' as const,
      },
    },
  ];

  const outputs: RawPhotoInput[] = [];
  for (const s of specs) {
    const bytes = await loadBundledSampleBytes(
      s.assetPath,
      s.fallbackW,
      s.fallbackH,
      s.fallbackColors
    );
    outputs.push({
      fileName: s.fileName,
      mimeType: 'image/jpeg',
      bytes,
      exifOverride: s.exifOverride,
      initialNote: s.initialNote,
      isSample: true,
    });
  }
  return outputs;
}
