import type { RawPhotoInput } from '../types/library';

function canvasToBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve) => {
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
      0.95
    );
  });
}

export async function generateCuratedSampleArtworks(): Promise<RawPhotoInput[]> {
  const specs = [
    {
      fileName: 'OPPO_Hasselblad_GoldenPeak.jpg',
      w: 1600,
      h: 1120,
      draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
        const sky = ctx.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#0b132b');
        sky.addColorStop(0.42, '#3a1c3f');
        sky.addColorStop(0.7, '#d95d39');
        sky.addColorStop(1, '#120d18');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);

        const sun = ctx.createRadialGradient(w * 0.68, h * 0.36, 10, w * 0.68, h * 0.36, w * 0.42);
        sun.addColorStop(0, 'rgba(255, 224, 140, 0.95)');
        sun.addColorStop(0.35, 'rgba(245, 158, 11, 0.5)');
        sun.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = sun;
        ctx.fillRect(0, 0, w, h);

        // Snow peak silhouette with golden rim
        ctx.beginPath();
        ctx.moveTo(0, h * 0.72);
        ctx.lineTo(w * 0.28, h * 0.46);
        ctx.lineTo(w * 0.46, h * 0.56);
        ctx.lineTo(w * 0.66, h * 0.29);
        ctx.lineTo(w * 0.88, h * 0.54);
        ctx.lineTo(w, h * 0.49);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const peakGrad = ctx.createLinearGradient(w * 0.5, h * 0.28, w * 0.7, h * 0.78);
        peakGrad.addColorStop(0, '#fde68a');
        peakGrad.addColorStop(0.35, '#9a3412');
        peakGrad.addColorStop(1, '#090a10');
        ctx.fillStyle = peakGrad;
        ctx.fill();

        // Still alpine lake mirror reflection
        const lake = ctx.createLinearGradient(0, h * 0.7, 0, h);
        lake.addColorStop(0, 'rgba(251, 191, 36, 0.32)');
        lake.addColorStop(0.4, 'rgba(30, 58, 138, 0.55)');
        lake.addColorStop(1, '#05070c');
        ctx.fillStyle = lake;
        ctx.fillRect(0, h * 0.71, w, h * 0.29);
      },
      exifOverride: {
        make: 'OPPO',
        model: 'OPPO Find X9 Pro',
        lensModel: 'Hasselblad 23mm f/1.6',
        focalLength: 8.5,
        focalLengthEquivalent: 23,
        fNumber: 1.6,
        exposureTime: '1/320s',
        iso: 64,
        capturedAt: Date.now() - 86400000 * 5,
      },
      initialNote: {
        title: '冷噶错的日照金山',
        locationText: '川西 · 海拔 4550m',
        content: '零下七度在冰湖边等风停了整整二十分钟，当最后一缕金光落在山脊上的瞬间，连呼吸都不敢用力。',
        fontFamily: 'serif-cn' as const,
        inkColor: '#FDE68A' as const,
      },
    },
    {
      fileName: 'OPPO_Hasselblad_RainNeon.jpg',
      w: 1120,
      h: 1560,
      draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#040814');
        bg.addColorStop(0.5, '#0f172a');
        bg.addColorStop(1, '#07090f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        const orbs = [
          { x: 0.3, y: 0.35, r: 0.32, c: 'rgba(56, 189, 248, 0.72)' },
          { x: 0.72, y: 0.42, r: 0.28, c: 'rgba(244, 63, 94, 0.68)' },
          { x: 0.48, y: 0.65, r: 0.36, c: 'rgba(251, 191, 36, 0.48)' },
          { x: 0.25, y: 0.78, r: 0.25, c: 'rgba(14, 165, 233, 0.55)' },
        ];
        for (const o of orbs) {
          const g = ctx.createRadialGradient(w * o.x, h * o.y, 6, w * o.x, h * o.y, w * o.r);
          g.addColorStop(0, o.c);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }

        // Wet asphalt vertical reflections
        for (let i = 0; i < 36; i++) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(125,211,252,0.08)' : 'rgba(251,113,133,0.07)';
          ctx.fillRect((w / 36) * i, h * 0.58, 8, h * 0.42);
        }
      },
      exifOverride: {
        make: 'OPPO',
        model: 'OPPO Find X9 Pro',
        lensModel: 'Hasselblad Tele 73mm f/2.6',
        focalLength: 19.2,
        focalLengthEquivalent: 73,
        fNumber: 2.6,
        exposureTime: '1/125s',
        iso: 400,
        capturedAt: Date.now() - 86400000 * 2,
      },
      initialNote: {
        title: '雨夜街角的散景',
        locationText: '上海 · 武康路夜雨',
        content: '73mm 中长焦刚好把湿漉漉的霓虹压成一层柔和的光斑，雨滴敲在伞面上的节奏像老电影。',
        fontFamily: 'handwriting' as const,
        inkColor: '#BAE6FD' as const,
      },
    },
    {
      fileName: 'OPPO_Hasselblad_DuneShadow.jpg',
      w: 1560,
      h: 1040,
      draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#1c1917');
        bg.addColorStop(0.5, '#78350f');
        bg.addColorStop(1, '#0c0a09');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        ctx.beginPath();
        ctx.moveTo(0, h * 0.65);
        ctx.bezierCurveTo(w * 0.35, h * 0.32, w * 0.62, h * 0.82, w, h * 0.44);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();

        const dune = ctx.createLinearGradient(0, h * 0.35, w, h * 0.9);
        dune.addColorStop(0, '#fbbf24');
        dune.addColorStop(0.52, '#b45309');
        dune.addColorStop(1, '#140c06');
        ctx.fillStyle = dune;
        ctx.fill();
      },
      exifOverride: {
        make: 'OPPO',
        model: 'OPPO Find X9 Pro',
        lensModel: 'Hasselblad Periscope 135mm',
        focalLength: 34.0,
        focalLengthEquivalent: 135,
        fNumber: 4.3,
        exposureTime: '1/1000s',
        iso: 50,
        capturedAt: Date.now() - 86400000,
      },
      initialNote: {
        title: '风与沙脊的分界线',
        locationText: '敦煌 · 鸣沙山日暮',
        content: '长焦把明暗交界线切得像刀锋一样干净，光和影自己就讲完了整段故事。',
        fontFamily: 'sans-modern' as const,
        inkColor: '#FDBA74' as const,
      },
    },
  ];

  const outputs: RawPhotoInput[] = [];
  for (const s of specs) {
    const canvas = document.createElement('canvas');
    canvas.width = s.w;
    canvas.height = s.h;
    const ctx = canvas.getContext('2d');
    if (ctx) s.draw(ctx, s.w, s.h);
    const bytes = await canvasToBytes(canvas);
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
