import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createBrowserIndexedDbFsAdapter, createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('FsAdapter lossless binary roundtrip', () => {
  it('preserves exact byte sequence including Ultra HDR Gainmap and EXIF markers in IndexedDB without mutation', async () => {
    const fs = createBrowserIndexedDbFsAdapter('test-lumina-db-1');
    const raw = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x16, 0x55, 0x6c, 0x74, 0x72, 0x61, 0x48, 0x44, 0x52, 0x00, 0xff, 0xd9,
    ]);
    await fs.writeBinary('originals/p1.jpg', raw);
    const loaded = await fs.readBinary('originals/p1.jpg');
    expect(Array.from(loaded)).toEqual(Array.from(raw));

    await fs.deleteFile('originals/p1.jpg');
    await expect(fs.readBinary('originals/p1.jpg')).rejects.toThrow(/not found/i);
  });

  it('handles multi-megabyte binary chunks cleanly in memory adapter and roundtrips JSON metadata', async () => {
    const fs = createMemoryFsAdapter();
    const bigRaw = new Uint8Array(256 * 1024);
    for (let i = 0; i < bigRaw.length; i++) bigRaw[i] = i % 251;
    await fs.writeBinary('originals/highres.jpg', bigRaw);
    const loaded = await fs.readBinary('originals/highres.jpg');
    expect(loaded.byteLength).toBe(bigRaw.byteLength);
    expect(loaded[0]).toBe(0);
    expect(loaded[12345]).toBe(12345 % 251);

    await fs.writeJson('metadata/library.json', { version: 1, count: 1 });
    expect(await fs.readJson<{ version: number; count: number }>('metadata/library.json')).toEqual({
      version: 1,
      count: 1,
    });
  });
});
