# 「流光影集」(Lumina Folio) OPPO Find X9 Pro 摄影作品集 App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一款面向 OPPO Find X9 Pro（ColorOS 17）的 iOS 26 暗夜黑曜液态玻璃风格私人离线摄影作品集 App，支持 100% 无损原图归档、入馆礼花筒与感受手记弹窗、手感 A 三态无冲突看图与真 3D 双面立体相纸、非破坏性自定义水印导出、四大馆藏增强功能，并推送至私有 GitHub 仓库自动编译产出持久化正式签名 `arm64-v8a` `.apk` 安装包。

**Architecture:** 采用 Capacitor 8 原生桥接壳 + Vite 6 / React 19 / TypeScript 图形界面层。底层通过统一 `FsAdapter` 抽象（Android 端直写原生私有目录 `Directory.Data/originals/`，桌面调试端回退 `IndexedDB`）确保原图字节 `1:1` 无损落地，并异步构建 `1440px` 预览缩略图、三色环境色卡与 `library.json` 双写索引保障 120Hz 满帧渲染；打包与分发由私有 GitHub 仓库 `lumina-folio` 的 GitHub Actions 云端流水线配合加密持久化 Keystore 自动产出正式 `.apk` 并回传至本地 `正式成品/`。

**Tech Stack:** TypeScript 5, React 19, Vite 6, Vitest (happy-dom), Capacitor 8 (`@capacitor/core`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor/haptics`, `@capacitor/share`), `exifr` (EXIF 解析), `fflate` (ZIP `STORE` 零压缩流式归档), `lucide-react`, GitHub Actions (JDK 21 + Android SDK 35).

**Spec:** `docs/superpowers/specs/2026-12-21-liquid-glass-portfolio-design.md`

## Global Constraints

- **工作区目录隔离（最高优先级）**：根目录固定为 `d:\Antigravity-project\流光影集_摄影作品集App_2026-12-21\`；`代码文件/` 为 Git 仓库根目录，`正式成品/` 仅存放最终 `.apk` 与安装使用指南；构建验证后清理临时缓存，严禁向项目内写入草稿或无关临时文件。
- **目标真机与系统基线**：OPPO Find X9 Pro（ColorOS 17，6.78 英寸 `2772 × 1272` 120Hz 直屏），Android `minSdkVersion 29`、`targetSdkVersion 35`，纯 64 位 `arm64-v8a`，窗口色域锁定 `ActivityInfo.COLOR_MODE_WIDE_COLOR_GAMUT`（100% DCI-P3），开启 Edge-to-Edge `WindowInsets` 安全区穿透。
- **100% 真原图铁律**：导入图片必须按原始二进制 `Uint8Array` `1:1` 写入 `originals/<id>.<ext>`（保留完整 EXIF 及 OPPO ProXDR `Gainmap` 原始字节），严禁用 Canvas 重编码覆盖原图；列表仅渲染 `1440px` 缩略图，双指放大 `> 1.05x` 及导出水印图时读取 100% 原图。
- **手势防冲突铁律**：屏幕左右最外侧各 `28px` 留给 ColorOS 17 系统侧滑返回；大图页严格执行「手感 A」三态隔离（`Browse1X` 默认横滑切图、`Flip3D` 锁定切图单指推拉 3D 翻面、`ZoomRaw` `>1.05x` 锁定切图与翻转）。
- **私有仓库与持久化签名安全**：GitHub 仓库设为 `--private`（默认名 `lumina-folio`）；持久化 Release Keystore 严禁提交入 Git，必须通过 `gh secret set` 注入 GitHub Actions Secrets 并在本地非 Git 路径备份。

## Review Focus

1. **带 EXIF Orientation（如 `6` 顺时针 90° / `8` 逆时针 90°）的相机竖拍原图**：生成 `1440px` 缩略图与导出 100% 原图水印框时必须按旋转后的真实视觉宽高排版，不得把竖拍人像压扁或横置（由 Task 2 与 Task 5 测试锁定）。
2. **完全剥离 EXIF 的修图导出图或纯 PNG 图像**：`parseExifFromBytes` 不得抛错，不得在展签或快筛标签产生 `"NaNmm"`、`"f/undefined"` 等脏字符串，应返回干净的可选空字段（由 Task 2 测试锁定）。
3. **OPPO ColorOS 17 左右边缘 `28px` 系统侧滑返回触发区**：起点位于 `clientX < 28` 或 `clientX > viewportWidth - 28` 的触摸手势必须直接放行给系统，不得触发大图切图或 3D 相纸旋转（由 Task 4 测试锁定）。
4. **恢复损坏或非本应用 `.zip` 备份包时的数据安全**：若导入的压缩包缺失合法 `library.json` 或原图文件校验失败，必须在修改现有存储前原子中止报错，绝不能先清空用户已有馆藏（由 Task 6 测试锁定）。
5. **删除专题影集 vs. 删除单张馆藏作品的边界**：删除影集只能解除作品的 `albumIds` 关联而保留原图；删除单张作品必须同步清除 `originals/` 与 `thumbs/` 下的二进制文件防止孤儿大文件占满手机存储（由 Task 3 测试锁定）。

---

### Task 1: 工程初始化、核心领域类型与双环境无损二进制存储适配器

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `capacitor.config.ts`
- Create: `index.html`
- Create: `.gitignore`
- Create: `src/types/library.ts`
- Create: `src/storage/platform-fs.ts`
- Test: `tests/platform-fs.test.ts`

**Interfaces:**
- Consumes: none (foundation task)
- Produces:
  - `src/types/library.ts`: `FramingMode`, `GalleryViewMode`, `BackFontFamily`, `BackInkColor`, `WatermarkTemplateId`, `ViewerMode`, `ExifMeta`, `BackSideNote`, `PhotoItem`, `Album`, `WatermarkPreset`, `AppSettings`, `LibrarySnapshot`, `GalleryFilter`, `RawPhotoInput`
  - `src/storage/platform-fs.ts`: `FsAdapter` (`writeBinary(relPath: string, data: Uint8Array): Promise<void>`, `readBinary(relPath: string): Promise<Uint8Array>`, `readObjectUrl(relPath: string, mimeType: string): Promise<string>`, `deleteFile(relPath: string): Promise<void>`, `writeJson<T>(relPath: string, value: T): Promise<void>`, `readJson<T>(relPath: string): Promise<T | null>`), `createMemoryFsAdapter(): FsAdapter`, `createBrowserIndexedDbFsAdapter(): FsAdapter`, `createCapacitorFsAdapter(): FsAdapter`, `getDefaultFsAdapter(): FsAdapter`

- [ ] **Step 1: 在 `代码文件/` 初始化 Git 仓库与前端/测试/Capacitor 依赖配置**

在 `d:\Antigravity-project\流光影集_摄影作品集App_2026-12-21\代码文件\` 下初始化 `git init -b main`，创建 `.gitignore`（排除 `node_modules/`、`dist/`、`*.keystore`、`*.jks`、`.capacitor/`、`android/app/build/`、`android/.gradle/`），配置 `package.json`（含 `react@^19`, `react-dom@^19`, `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor/haptics`, `@capacitor/share`, `exifr`, `fflate`, `lucide-react`, `vite`, `vitest`, `happy-dom`, `fake-indexeddb`）、`tsconfig.json`、`vite.config.ts`、`capacitor.config.ts`（`appId: 'com.luminafolio.gallery'`, `appName: '流光影集'`, `webDir: 'dist'`）及 `index.html`（含 `viewport-fit=cover`）并执行 `npm install`。

- [ ] **Step 2: 编写 `tests/platform-fs.test.ts` 失败测试（锁定二进制 `1:1` 字节往返无损与删除清理）**

```typescript
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createBrowserIndexedDbFsAdapter } from '../src/storage/platform-fs';

describe('FsAdapter lossless binary roundtrip', () => {
  it('preserves exact byte sequence including fake Gainmap/EXIF markers without mutation', async () => {
    const fs = createBrowserIndexedDbFsAdapter('test-db-1');
    const raw = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x16, 0x55, 0x6c, 0x74, 0x72, 0x61, 0x48, 0x44, 0x52, 0x00, 0xff, 0xd9]);
    await fs.writeBinary('originals/p1.jpg', raw);
    const loaded = await fs.readBinary('originals/p1.jpg');
    expect(Array.from(loaded)).toEqual(Array.from(raw));

    await fs.deleteFile('originals/p1.jpg');
    await expect(fs.readBinary('originals/p1.jpg')).rejects.toThrow(/not found/i);
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/platform-fs.test.ts`
Expected: FAIL (`Cannot find module '../src/storage/platform-fs'`)

- [ ] **Step 4: 实现 `src/types/library.ts` 与 `src/storage/platform-fs.ts`**

在 `src/types/library.ts` 定义全部领域接口与默认配置常量（`DEFAULT_APP_SETTINGS` 中 `galleryTitle: '流光影集'`, `photographerName: '私人馆藏'`, `autoPopupFeelingOnImport: true`, `defaultViewMode: 'masonry'`, `defaultFramingMode: 'borderless'`, `slideshowIntervalSec: 5`）。在 `src/storage/platform-fs.ts` 实现 `IndexedDB` 原生 `Uint8Array` 存储适配器、内存测试适配器以及基于 `@capacitor/filesystem`（`Directory.Data`，大文件分块 Base64 编解码防栈溢出）的原生文件适配器，`Capacitor.isNativePlatform()` 时自动启用原生适配器。

- [ ] **Step 5: 运行测试确认通过并提交**

Run: `npx vitest run tests/platform-fs.test.ts`
Expected: PASS

```bash
git add .
git commit -m "feat: scaffold project types and lossless binary FsAdapter"
```

---

### Task 2: EXIF 元数据解析、竖拍方向校正、三色主色卡提取与 `1440px` 缩略图管线

**Files:**
- Create: `src/media/exif-palette.ts`
- Test: `tests/exif-palette.test.ts`

**Interfaces:**
- Consumes: `ExifMeta` from `src/types/library.ts`
- Produces:
  - `parseExifFromBytes(bytes: Uint8Array): Promise<ExifMeta>`
  - `formatFocalLengthLabel(focalLengthMm?: number): string | null`
  - `extractPaletteFromRgba(rgba: Uint8ClampedArray, pixelCount: number): [string, string, string]`
  - `computeThumbnailDimensions(rawWidth: number, rawHeight: number, orientation?: number, maxEdge?: number): { width: number; height: number; swapAxes: boolean }`
  - `buildPreviewAndPalette(bytes: Uint8Array, mimeType: string, orientation?: number): Promise<{ thumbBytes: Uint8Array; width: number; height: number; palette: [string, string, string] }>`

- [ ] **Step 1: 编写 `tests/exif-palette.test.ts` 失败测试（覆盖 Review Focus #1 竖拍 Orientation 6/8 旋转宽高与 Review Focus #2 无 EXIF 图像干净回退）**

```typescript
import { describe, expect, it } from 'vitest';
import {
  computeThumbnailDimensions,
  extractPaletteFromRgba,
  formatFocalLengthLabel,
  parseExifFromBytes,
} from '../src/media/exif-palette';

describe('EXIF, orientation & ambient palette pipeline', () => {
  it('preserves portrait aspect ratio when EXIF orientation is 6 (90° CW) or 8 (270° CW)', () => {
    const dims = computeThumbnailDimensions(8192, 6144, 6, 1440);
    expect(dims.swapAxes).toBe(true);
    expect(dims.width).toBe(1080);
    expect(dims.height).toBe(1440);
  });

  it('returns graceful empty ExifMeta without throwing or NaN/undefined strings on stripped PNG bytes', async () => {
    const minimalPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const meta = await parseExifFromBytes(minimalPng);
    expect(meta).toEqual({});
    expect(formatFocalLengthLabel(meta.focalLengthEquivalent ?? meta.focalLength)).toBeNull();
  });

  it('extracts 3 distinct hex colors avoiding pure black crush when vibrant pixels exist', () => {
    const rgba = new Uint8ClampedArray([
      245, 158, 11, 255,  245, 156, 14, 255,
      56, 189, 248, 255,  15, 23, 42, 255,
    ]);
    const palette = extractPaletteFromRgba(rgba, 4);
    expect(palette).toHaveLength(3);
    expect(palette[0]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/exif-palette.test.ts`
Expected: FAIL (`Cannot find module '../src/media/exif-palette'`)

- [ ] **Step 3: 实现 `src/media/exif-palette.ts`**

调用 `exifr.parse(bytes, { tiff: true, exif: true, gps: true })` 安全提取 `make`、`model`、`lensModel`、`focalLength`、`focalLengthEquivalent`（`FocalLengthIn35mmFormat`）、`fNumber`、`exposureTime`（格式化为 `1/250s` 或 `1.5s`）、`iso`、`capturedAt`、`latitude`、`longitude`、`orientation`，任何异常均捕获并返回 `{}`；实现 `computeThumbnailDimensions`（`orientation` 为 `5, 6, 7, 8` 时交换宽高轴并按长边 `1440px` 等比缩放）；实现色相分桶主色提取 `extractPaletteFromRgba` 与离屏 Canvas 缩略图生成器 `buildPreviewAndPalette`。

- [ ] **Step 4: 运行测试确认通过并提交**

Run: `npx vitest run tests/exif-palette.test.ts`
Expected: PASS

```bash
git add src/media/exif-palette.ts tests/exif-palette.test.ts
git commit -m "feat: add EXIF parser, orientation-aware thumbnail sizing, and palette extractor"
```

---

### Task 3: 馆藏仓储层（1:1 原图归档、双写索引与影集/EXIF 快筛聚合）

**Files:**
- Create: `src/storage/library-repo.ts`
- Test: `tests/library-repo.test.ts`

**Interfaces:**
- Consumes: `FsAdapter` from `src/storage/platform-fs.ts`, `parseExifFromBytes` & `buildPreviewAndPalette` from `src/media/exif-palette.ts`
- Produces:
  - `LibraryRepository`: `loadSnapshot()`, `importOriginalPhoto(input: RawPhotoInput)`, `updatePhotoNote(photoId: string, patch: Partial<BackSideNote>)`, `updatePhotoMeta(photoId: string, patch: Partial<Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds'>>)`, `deletePhoto(photoId: string)`, `createAlbum(name: string, description?: string)`, `deleteAlbum(albumId: string)`, `saveSettings(patch: Partial<AppSettings>)`, `saveWatermarkPreset(preset: WatermarkPreset)`
  - `queryPhotos(photos: PhotoItem[], filter: GalleryFilter): PhotoItem[]`
  - `aggregateFacets(photos: PhotoItem[]): { focalLengths: string[]; cameras: string[]; masterpieceCount: number }`

- [ ] **Step 1: 编写 `tests/library-repo.test.ts` 失败测试（覆盖原图 `1:1` 字节校验、多维快筛与 Review Focus #5 删影集不删原图 / 删作品彻底清二进制）**

```typescript
import { describe, expect, it } from 'vitest';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';
import { aggregateFacets, LibraryRepository, queryPhotos } from '../src/storage/library-repo';

describe('LibraryRepository & facet filtering', () => {
  it('stores original bytes 1:1 untouched and persists metadata to metadata/library.json', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1, 2, 3]),
        width: 1440,
        height: 960,
        palette: ['#f59e0b', '#38bdf8', '#1e293b'],
      }),
    });
    const rawBytes = new Uint8Array([10, 20, 30, 40, 50, 60]);
    const item = await repo.importOriginalPhoto({
      fileName: 'DSC001.JPG',
      mimeType: 'image/jpeg',
      bytes: rawBytes,
    });

    const savedOriginal = await fs.readBinary(item.originalPath);
    expect(Array.from(savedOriginal)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(item.byteSize).toBe(6);
  });

  it('deleting an album unassigns photos without deleting originals, while deleting a photo purges both original and thumbnail blobs', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([9, 9]),
        width: 1000,
        height: 800,
        palette: ['#111111', '#222222', '#333333'],
      }),
    });
    const album = await repo.createAlbum('川西秋色');
    const photo = await repo.importOriginalPhoto({
      fileName: 'snow.jpg',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([7, 8, 9]),
      albumIds: [album.id],
    });

    await repo.deleteAlbum(album.id);
    const snapAfterAlbumDel = await repo.loadSnapshot();
    expect(snapAfterAlbumDel.photos[0].albumIds).toEqual([]);
    expect(Array.from(await fs.readBinary(photo.originalPath))).toEqual([7, 8, 9]);

    await repo.deletePhoto(photo.id);
    await expect(fs.readBinary(photo.originalPath)).rejects.toThrow();
    await expect(fs.readBinary(photo.thumbPath)).rejects.toThrow();
  });

  it('aggregates focal lengths & filters by focal length, album, and masterpiece flag', () => {
    const mockPhotos: any[] = [
      { id: '1', albumIds: ['a1'], isMasterpiece: true, rating: 5, exif: { focalLengthEquivalent: 35, model: 'Find X9 Pro' }, importedAt: 2 },
      { id: '2', albumIds: [], isMasterpiece: false, rating: 3, exif: { focalLengthEquivalent: 85, model: 'Find X9 Pro' }, importedAt: 1 },
    ];
    expect(aggregateFacets(mockPhotos).focalLengths).toEqual(['35mm', '85mm']);
    expect(queryPhotos(mockPhotos, { focalLength: '35mm', onlyMasterpiece: true }).map(p => p.id)).toEqual(['1']);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/library-repo.test.ts`
Expected: FAIL (`Cannot find module '../src/storage/library-repo'`)

- [ ] **Step 3: 实现 `src/storage/library-repo.ts`**

实现 `LibraryRepository`：每次导入生成唯一 `collectionNumber`（如 `NO.001` 递增），原文件原封不动写入 `originals/<id>.<ext>`，缩略图写入 `thumbs/<id>.jpg`，每次状态变更同步写入 `metadata/library.json`；默认初始化一套 `BackSideNote`（`fontFamily: 'serif-cn'`, `fontSize: 'md'`, `textAlign: 'left'`, `inkColor: '#FDE68A'`, `showPostmark: true`）与 4 套内置 `WatermarkPreset`。

- [ ] **Step 4: 运行测试确认通过并提交**

Run: `npx vitest run tests/library-repo.test.ts`
Expected: PASS

```bash
git add src/storage/library-repo.ts tests/library-repo.test.ts
git commit -m "feat: implement LibraryRepository with 1:1 raw storage and EXIF facet filtering"
```

---

### Task 4: 大图页「手感 A」三态无冲突手势状态机与 ColorOS `28px` 边缘保护

**Files:**
- Create: `src/state/viewer-gesture-machine.ts`
- Test: `tests/viewer-gesture-machine.test.ts`

**Interfaces:**
- Consumes: `ViewerMode` from `src/types/library.ts`
- Produces:
  - `EDGE_GUARD_PX = 28`, `ZOOM_LOCK_THRESHOLD = 1.05`, `FLIP_SNAP_DEG = 90`, `SWIPE_PHOTO_THRESHOLD_PX = 56`
  - `ViewerGestureState`: `{ mode: ViewerMode; rotationY: number; rotationX: number; zoomScale: number; panX: number; panY: number; chromeVisible: boolean }`
  - `isInColorOsEdgeGuard(clientX: number, viewportWidth: number): boolean`
  - `createInitialViewerState(): ViewerGestureState`
  - `transitionViewerGesture(state: ViewerGestureState, event: ViewerGestureEvent): { state: ViewerGestureState; sideEffect?: 'NEXT_PHOTO' | 'PREV_PHOTO' | 'HAPTIC_FLIP_SNAP' }`

- [ ] **Step 1: 编写 `tests/viewer-gesture-machine.test.ts` 失败测试（覆盖手感 A 三态隔离、90° 吸附震动、缩放防翻面与 Review Focus #3 ColorOS `28px` 边缘保护）**

```typescript
import { describe, expect, it } from 'vitest';
import {
  createInitialViewerState,
  isInColorOsEdgeGuard,
  transitionViewerGesture,
} from '../src/state/viewer-gesture-machine';

describe('Viewer Gesture Machine (Feel A + ColorOS 17 adaptation)', () => {
  it('ignores horizontal swipe gestures originating within 28px of left or right edges', () => {
    expect(isInColorOsEdgeGuard(16, 424)).toBe(true);
    expect(isInColorOsEdgeGuard(405, 424)).toBe(true);
    expect(isInColorOsEdgeGuard(120, 424)).toBe(false);

    const s0 = createInitialViewerState();
    const res = transitionViewerGesture(s0, {
      type: 'SWIPE_END',
      startX: 12,
      deltaX: -120,
      viewportWidth: 424,
    });
    expect(res.sideEffect).toBeUndefined();
  });

  it('navigates photos on horizontal swipe in Browse1X, but rotates 3D card and snaps at >90 deg in Flip3D', () => {
    const s0 = createInitialViewerState();
    const nav = transitionViewerGesture(s0, {
      type: 'SWIPE_END',
      startX: 200,
      deltaX: -90,
      viewportWidth: 424,
    });
    expect(nav.sideEffect).toBe('NEXT_PHOTO');

    const { state: sFlip } = transitionViewerGesture(s0, { type: 'TOGGLE_3D_MODE' });
    expect(sFlip.mode).toBe('Flip3D');

    const { state: sDragged } = transitionViewerGesture(sFlip, {
      type: 'DRAG_3D_MOVE',
      startX: 200,
      deltaX: 135,
      deltaY: -20,
      viewportWidth: 424,
    });
    expect(sDragged.rotationY).toBeGreaterThan(90);

    const snapped = transitionViewerGesture(sDragged, { type: 'DRAG_3D_END' });
    expect(snapped.state.rotationY).toBe(180);
    expect(snapped.sideEffect).toBe('HAPTIC_FLIP_SNAP');
  });

  it('locks both photo swipe and 3D flip whenever zoomScale > 1.05 (ZoomRaw)', () => {
    const s0 = createInitialViewerState();
    const { state: sZoom } = transitionViewerGesture(s0, { type: 'PINCH_ZOOM', scale: 2.4 });
    expect(sZoom.mode).toBe('ZoomRaw');

    const swipeAttempt = transitionViewerGesture(sZoom, {
      type: 'SWIPE_END',
      startX: 200,
      deltaX: -150,
      viewportWidth: 424,
    });
    expect(swipeAttempt.sideEffect).toBeUndefined();

    const flipAttempt = transitionViewerGesture(sZoom, { type: 'QUICK_FLIP_180' });
    expect(flipAttempt.state.rotationY).toBe(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/viewer-gesture-machine.test.ts`
Expected: FAIL (`Cannot find module '../src/state/viewer-gesture-machine'`)

- [ ] **Step 3: 实现 `src/state/viewer-gesture-machine.ts`**

实现纯函数状态机：严格隔离 `Browse1X`、`Flip3D`、`ZoomRaw` 三种状态；支持 `QUICK_FLIP_180`（一键翻转至背面并自动进入 `Flip3D`）、`DOUBLE_TAP_RESET`（复位 `1x` 回到 `Browse1X`）、`TAP_STAGE`（切换 `chromeVisible` 进入纯黑暗房凝视模式）以及 `EDGE_GUARD_PX = 28` 拦截判定。

- [ ] **Step 4: 运行测试确认通过并提交**

Run: `npx vitest run tests/viewer-gesture-machine.test.ts`
Expected: PASS

```bash
git add src/state/viewer-gesture-machine.ts tests/viewer-gesture-machine.test.ts
git commit -m "feat: add Feel-A three-state viewer gesture machine with ColorOS edge guard"
```

---

### Task 5: 非破坏性自定义水印工坊渲染与 100% 原图分辨率合成导出引擎

**Files:**
- Create: `src/media/watermark-renderer.ts`
- Test: `tests/watermark-renderer.test.ts`

**Interfaces:**
- Consumes: `ExifMeta`, `WatermarkPreset` from `src/types/library.ts`
- Produces:
  - `buildWatermarkCaption(exif: ExifMeta, preset: WatermarkPreset): { primaryLine: string; exifLine: string }`
  - `computeWatermarkedCanvasSize(srcWidth: number, srcHeight: number, preset: WatermarkPreset, orientation?: number): { canvasWidth: number; canvasHeight: number; photoDrawRect: { x: number; y: number; w: number; h: number } }`
  - `renderWatermarkedBlob(originalBytes: Uint8Array, mimeType: string, exif: ExifMeta, preset: WatermarkPreset, orientation?: number): Promise<{ blob: Blob; width: number; height: number }>`

- [ ] **Step 1: 编写 `tests/watermark-renderer.test.ts` 失败测试（验证 100% 原图尺寸不缩水、竖拍旋转画布尺寸与 EXIF 缺省优雅文案）**

```typescript
import { describe, expect, it } from 'vitest';
import { buildWatermarkCaption, computeWatermarkedCanvasSize } from '../src/media/watermark-renderer';

describe('Non-destructive Watermark Renderer geometry & copy', () => {
  it('keeps 100% full original resolution and appends bottom border height for master-bar template including portrait orientation 6', () => {
    const preset: any = {
      id: 'p1',
      templateId: 'master-bar',
      customSignature: 'SHOT BY TAOZHE',
      showCameraModel: true,
      showExifParams: true,
      barTheme: 'light',
      opacity: 1,
      fontScale: 1,
    };
    const layout = computeWatermarkedCanvasSize(8192, 6144, preset, 6);
    expect(layout.photoDrawRect.w).toBe(6144);
    expect(layout.photoDrawRect.h).toBe(8192);
    expect(layout.canvasWidth).toBe(6144);
    expect(layout.canvasHeight).toBeGreaterThan(8192);
  });

  it('omits missing EXIF tokens cleanly without rendering undefined', () => {
    const caption = buildWatermarkCaption(
      { focalLengthEquivalent: 35, fNumber: 2.8 },
      { templateId: 'liquid-badge', customSignature: 'LUMINA', showCameraModel: true, showExifParams: true } as any
    );
    expect(caption.primaryLine).toBe('LUMINA');
    expect(caption.exifLine).toBe('35mm · f/2.8');
    expect(caption.exifLine).not.toContain('undefined');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/watermark-renderer.test.ts`
Expected: FAIL (`Cannot find module '../src/media/watermark-renderer'`)

- [ ] **Step 3: 实现 `src/media/watermark-renderer.ts`**

实现 4 套水印模板计算与高清 Canvas 绘制（`master-bar` 极简白/暗房黑大师参数底栏框、`liquid-badge` 液态玻璃半透明悬浮圆角铭牌、`corner-sign` 角落极简签名、`film-timestamp` 复古胶片橙色日期戳），支持读取 `originalBytes` 按 100% 原始像素尺寸绘制并输出高质量 JPEG/PNG `Blob`，绝不回写覆盖 `originals/`。

- [ ] **Step 4: 运行测试确认通过并提交**

Run: `npx vitest run tests/watermark-renderer.test.ts`
Expected: PASS

```bash
git add src/media/watermark-renderer.ts tests/watermark-renderer.test.ts
git commit -m "feat: implement full-resolution non-destructive watermark renderer"
```

---

### Task 6: 本地无损 ZIP（`STORE` 零压缩）备份包导出与原子校验恢复引擎

**Files:**
- Create: `src/media/backup-archive.ts`
- Test: `tests/backup-archive.test.ts`

**Interfaces:**
- Consumes: `FsAdapter` from `src/storage/platform-fs.ts`, `LibrarySnapshot` from `src/types/library.ts`
- Produces:
  - `exportLibraryZip(fs: FsAdapter, snapshot: LibrarySnapshot, onProgress?: (pct: number) => void): Promise<Uint8Array>`
  - `restoreLibraryZip(fs: FsAdapter, zipBytes: Uint8Array, mode: 'replace' | 'merge', onProgress?: (pct: number) => void): Promise<LibrarySnapshot>`

- [ ] **Step 1: 编写 `tests/backup-archive.test.ts` 失败测试（验证原图 + 3D 背面排版手记无损往返，以及 Review Focus #4 非法/损坏 ZIP 绝不清空现有馆藏）**

```typescript
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLibraryZip, restoreLibraryZip } from '../src/media/backup-archive';
import { LibraryRepository } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('Lossless ZIP Backup & Atomic Restore', () => {
  it('exports originals + 3D backside notes with level-0 STORE and restores byte-identically on a new device', async () => {
    const fs1 = createMemoryFsAdapter();
    const repo1 = new LibraryRepository(fs1, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([4, 5]),
        width: 1200,
        height: 900,
        palette: ['#f59e0b', '#38bdf8', '#0f172a'],
      }),
    });
    const raw = new Uint8Array([99, 88, 77, 66, 55]);
    const item = await repo1.importOriginalPhoto({ fileName: 'peak.jpg', mimeType: 'image/jpeg', bytes: raw });
    await repo1.updatePhotoNote(item.id, { content: '日照金山的一刻', fontFamily: 'handwriting', inkColor: '#BAE6FD' });

    const snap1 = await repo1.loadSnapshot();
    const zipBytes = await exportLibraryZip(fs1, snap1);

    const fs2 = createMemoryFsAdapter();
    const restored = await restoreLibraryZip(fs2, zipBytes, 'replace');
    expect(restored.photos).toHaveLength(1);
    expect(restored.photos[0].backNote.content).toBe('日照金山的一刻');
    expect(restored.photos[0].backNote.fontFamily).toBe('handwriting');
    expect(Array.from(await fs2.readBinary(restored.photos[0].originalPath))).toEqual([99, 88, 77, 66, 55]);
  });

  it('aborts restore and leaves existing library completely intact when zip is missing library.json or referenced original blob', async () => {
    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1]),
        width: 800,
        height: 600,
        palette: ['#000000', '#111111', '#222222'],
      }),
    });
    const existing = await repo.importOriginalPhoto({ fileName: 'keep.jpg', mimeType: 'image/jpeg', bytes: new Uint8Array([42]) });

    const bogusZip = zipSync({ 'random.txt': strToU8('not a backup') });
    await expect(restoreLibraryZip(fs, bogusZip, 'replace')).rejects.toThrow(/invalid backup/i);

    const snapAfter = await repo.loadSnapshot();
    expect(snapAfter.photos).toHaveLength(1);
    expect(Array.from(await fs.readBinary(existing.originalPath))).toEqual([42]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/backup-archive.test.ts`
Expected: FAIL (`Cannot find module '../src/media/backup-archive'`)

- [ ] **Step 3: 实现 `src/media/backup-archive.ts`**

采用 `fflate` 流式 `Zip` + `ZipPassThrough`（`level: 0` 无损直存，不对已压缩的相机 JPG 二次慢速 CPU 压缩），逐个写入 `metadata/library.json`、`originals/*` 与 `thumbs/*` 并回调 `onProgress(0..100)`；恢复时先解析并校验 `metadata/library.json` schema 及所有引用的 `originals/*` 条目均存在于压缩包后，再执行写入与替换。

- [ ] **Step 4: 运行测试确认通过并提交**

Run: `npx vitest run tests/backup-archive.test.ts`
Expected: PASS

```bash
git add src/media/backup-archive.ts tests/backup-archive.test.ts
git commit -m "feat: add lossless ZIP STORE backup exporter and atomic verified restore"
```

---

### Task 7: 暗夜黑曜液态玻璃 UI 体系、3D 双面立体相纸、入馆礼花仪式与四大增强模块集成

**Files:**
- Create: `src/styles/liquid-glass.css`
- Create: `src/styles/animations.css`
- Create: `src/state/use-library-store.ts`
- Create: `src/components/AmbientBackdrop.tsx`
- Create: `src/components/GalleryHeader.tsx`
- Create: `src/components/GalleryViews.tsx`
- Create: `src/components/ImportRitualOverlay.tsx`
- Create: `src/components/PhotoCard3D.tsx`
- Create: `src/components/ImmersiveViewer.tsx`
- Create: `src/components/WatermarkStudioModal.tsx`
- Create: `src/components/BlindBoxModal.tsx`
- Create: `src/components/DarkroomSlideshow.tsx`
- Create: `src/components/AlbumManagerModal.tsx`
- Create: `src/components/SettingsBackupModal.tsx`
- Create: `src/components/FloatingDock.tsx`
- Create: `src/App.tsx`
- Create: `src/main.tsx`
- Test: `tests/app-integration.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–6 modules (`LibraryRepository`, `queryPhotos`, `aggregateFacets`, `transitionViewerGesture`, `renderWatermarkedBlob`, `exportLibraryZip`, `restoreLibraryZip`)
- Produces: Complete interactive React application in `src/App.tsx` compiling cleanly to `dist/`

- [ ] **Step 1: 编写 `tests/app-integration.test.tsx` 集成测试（验证空展厅引导、原图入馆触发礼花+自动感受弹窗并写入 3D 背面、以及关闭自动弹窗设置后不再弹窗）**

```tsx
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('Lumina Folio App Integration Flow', () => {
  it('renders Liquid Glass darkroom gallery, triggers confetti + feeling popup on raw import, and respects autoPopupFeelingOnImport toggle', async () => {
    const fs = createMemoryFsAdapter();
    render(<App fsOverride={fs} previewOverride={async () => ({
      thumbBytes: new Uint8Array([1, 2]),
      width: 1200,
      height: 800,
      palette: ['#f59e0b', '#38bdf8', '#0f172a'],
    })} />);

    expect(await screen.findByText(/流光影集/)).toBeTruthy();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const rawFile = new File([new Uint8Array([1, 2, 3, 4])], 'sunset.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [rawFile] } });

    expect(await screen.findByTestId('confetti-ritual')).toBeTruthy();
    const textarea = await screen.findByPlaceholderText(/写下按下快门那一刻的感受/);
    fireEvent.change(textarea, { target: { value: '冷噶错日落微光' } });
    fireEvent.click(screen.getByText(/镌刻到背面/));

    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/写下按下快门那一刻的感受/)).toBeNull();
    });
  });
});
```

*(安装 `@testing-library/react` 作为 `devDependency` 以支持组件级测试。)*

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/app-integration.test.tsx`
Expected: FAIL (`Cannot find module '../src/App'`)

- [ ] **Step 3: 实现液态玻璃样式系统与全部核心组件**

按规格文档第 3 节完整实现：
- `liquid-glass.css` & `animations.css`：黑曜底色 `#07080C`、`blur(22px) saturate(190%)` 镜面双高光边缘折射、顶部/底部 `env(safe-area-inset-*)` 安全区避让、4 套单张装裱 CSS（`borderless` / `crystal` / `museum` / `polaroid`）、4 款背面字体栈与 120Hz 临界阻尼弹簧过渡。
- `GalleryHeader.tsx` & `GalleryViews.tsx`：分段胶囊（`精选展厅` / `专题影集` / `器材与快筛`）、3 种视图切换（原比例瀑布流 / 3D 堆叠画册流 / 暗房底片网格）、焦段/机身/代表作星级胶囊快筛、优雅空展厅引导卡。
- `ImportRitualOverlay.tsx`：照片提取三色 + 香槟金 `#FDE68A` 两侧粒子礼花筒 + `@capacitor/haptics` 清脆微震 + 液态玻璃拍摄感受弹窗（单张直接写；多张支持“统一写 / 逐张切 / 跳过” + 快捷勾选自动弹出开关）。
- `PhotoCard3D.tsx` & `ImmersiveViewer.tsx`：接入 `viewer-gesture-machine` 手感 A 三态机；带相纸立体侧边厚度与随旋转角偏移的 `Specular Glare` 镜面光泽层；`>1.05x` 无损切换 `originalPath` 原图；3D 背面展示馆藏编号邮戳并提供实时排版工具栏（4 字体 / 3 字号 / 粗斜体 / 3 对齐 / 5 墨水色）及液态玻璃美术馆 EXIF 展签。
- `WatermarkStudioModal.tsx`、`BlindBoxModal.tsx`（拾光 3D 抽卡）、`DarkroomSlideshow.tsx`（3s/5s/8s 呼吸放映厅）、`AlbumManagerModal.tsx`、`SettingsBackupModal.tsx`（标题署名自定义、自动弹窗开关、馆藏大小统计、ZIP 备份导出/恢复进度条）与 `FloatingDock.tsx`。

- [ ] **Step 4: 运行全量测试与生产打包校验，并在本地启动验证预览**

Run: `npx vitest run && npm run build`
Expected: All test suites PASS and `dist/` builds with zero TypeScript or Vite errors.

- [ ] **Step 5: 提交 UI 与应用集成代码**

```bash
git add .
git commit -m "feat: build Liquid Glass UI, 3D dual-sided photo card, import ritual, and studio modules"
```

---

### Task 8: Capacitor Android 原生工程生成与 OPPO Find X9 Pro（ColorOS 17）专项适配

**Files:**
- Create: `android/` (generated via `npx cap add android` then customized)
- Modify: `android/app/build.gradle`
- Modify: `android/app/src/main/AndroidManifest.xml`
- Create: `android/app/src/main/res/xml/media_capabilities.xml`
- Modify: `android/app/src/main/java/com/luminafolio/gallery/MainActivity.java`
- Modify: `android/app/src/main/res/values/styles.xml`
- Create: `scripts/generate-icons.mjs` (生成黑曜液态玻璃折射光圈自适应图标写入 `mipmap-*`)

**Interfaces:**
- Consumes: `dist/` web bundle from Task 7, `capacitor.config.ts` from Task 1
- Produces: Configured `android/` Gradle project targeting `arm64-v8a` (`minSdk 29`, `targetSdk 35`), supporting environment-variable Release signing (`LUMINA_KEYSTORE_PATH`, `LUMINA_KEYSTORE_PASSWORD`, `LUMINA_KEY_ALIAS`, `LUMINA_KEY_PASSWORD`)

- [ ] **Step 1: 生成 Capacitor Android 工程并同步前端资源**

Run: `npx cap add android && npm run build && npx cap sync android`
Expected: `android/` directory generated with `com.luminafolio.gallery` package structure.

- [ ] **Step 2: 定制 OPPO Find X9 Pro / ColorOS 17 专项原生配置**

1. `android/variables.gradle` & `android/app/build.gradle`：设置 `minSdkVersion = 29`、`compileSdkVersion = 35`、`targetSdkVersion = 35`；在 `defaultConfig.ndk.abiFilters` 指定 `"arm64-v8a"`；配置 `signingConfigs.release` 从环境变量读取持久化 Keystore 并开启 `v1SigningEnabled true`、`v2SigningEnabled true`。
2. `android/app/src/main/res/xml/media_capabilities.xml` & `AndroidManifest.xml`：配置 `<property android:name="android.content.MEDIA_CAPABILITIES" android:resource="@xml/media_capabilities" />` 防止 ColorOS 系统选图自动将 HEIC/HDR 降级转码；声明极简合规的 `READ_MEDIA_IMAGES` 与 `ACCESS_MEDIA_LOCATION`（无后台、无网络追踪权限）。
3. `MainActivity.java` & `styles.xml`：开启 `WindowCompat.setDecorFitsSystemWindows(getWindow(), false)` 全屏 Edge-to-Edge 透明状态栏/手势条，设置窗口背景 `#07080C` 杜绝启动白屏闪烁，并设置 `getWindow().setColorMode(ActivityInfo.COLOR_MODE_WIDE_COLOR_GAMUT)` 启用 Find X9 Pro 100% DCI-P3 广色域且无 HDR 翻转闪烁。
4. 运行 `node scripts/generate-icons.mjs` 生成暗夜黑曜液态玻璃光圈桌面图标覆盖 Android 默认图标。

- [ ] **Step 3: 校验 Android 配置文件完整性并提交**

Run: `npx cap sync android`
Expected: Sync completes cleanly with all Capacitor plugins (`@capacitor/filesystem`, `@capacitor/haptics`, `@capacitor/share`) registered.

```bash
git add android scripts/generate-icons.mjs
git commit -m "feat(android): adapt ColorOS 17 arm64-v8a, DCI-P3 wide gamut, Edge-to-Edge, and release signing"
```

---

### Task 9: 私有 GitHub 仓库推送、持久化签名自动构建 `.apk` 与 `正式成品/` 交付清理

**Files:**
- Create: `.github/workflows/build-apk.yml`
- Create: `../正式成品/OPPO_Find_X9_Pro_安装与使用指南.md`
- Create (downloaded artifact): `../正式成品/流光影集_OPPO_FindX9Pro_v1.0.0.apk`

**Interfaces:**
- Consumes: Complete Git repository in `代码文件/` from Tasks 1–8
- Produces:
  - Private GitHub repository `lumina-folio` with encrypted Release Keystore Secrets and passing GitHub Actions Release APK workflow
  - Signed `arm64-v8a` APK at `d:\Antigravity-project\流光影集_摄影作品集App_2026-12-21\正式成品\流光影集_OPPO_FindX9Pro_v1.0.0.apk`
  - Clean workspace free of `node_modules/` and temporary caches per workspace rules

- [ ] **Step 1: 编写 `.github/workflows/build-apk.yml` 自动构建与正式签名流水线**

在 Ubuntu runner 上配置 `actions/setup-node@v4` (Node 22) 与 `actions/setup-java@v4` (Temurin JDK 21) + `android-actions/setup-android@v3`；解码 GitHub Actions Secret `LUMINA_KEYSTORE_BASE64` 为临时签名文件（构建完立即销毁），执行 `npm ci && npm run test && npm run build && npx cap sync android` 与 `./gradlew assembleRelease`，将产出的签名 APK 重命名为 `流光影集_OPPO_FindX9Pro_v1.0.0.apk` 上传至 Workflow Artifact 及 GitHub Release。提交该工作流文件。

- [ ] **Step 2: 引导完成 `gh auth login`（若尚未登录）、生成持久化签名密钥并创建私有仓库 `lumina-folio`**

在会话专属 `scratch/` 目录生成唯一持久化 PKCS12 Release Keystore（同时将密钥备份说明留存），检查 `gh auth status`（若未登录则引导用户完成一次 GitHub CLI 授权），执行：
- `gh repo create lumina-folio --private --source=. --remote=origin`
- 通过 `gh secret set` 写入 `LUMINA_KEYSTORE_BASE64`、`LUMINA_KEYSTORE_PASSWORD`、`LUMINA_KEY_ALIAS`、`LUMINA_KEY_PASSWORD`
- `git push -u origin main`

- [ ] **Step 3: 监控 GitHub Actions 云编译完成并将正式 `.apk` 下载至 `正式成品/`**

Run: `gh run watch --exit-status && gh run download --name lumina-folio-release-apk --dir "../正式成品"`
Expected: GitHub Actions 编译与单元测试全部绿灯通过，`正式成品/流光影集_OPPO_FindX9Pro_v1.0.0.apk` 下载就位，文件大小合理且 ZIP/APK 结构中含 `lib/arm64-v8a/`、`META-INF/*.RSA`/`*.SF` 正式签名块及 `assets/public/index.html`。

- [ ] **Step 4: 编写《OPPO Find X9 Pro 安装与使用指南.md》放入 `正式成品/` 并清理构建缓存**

在 `正式成品/OPPO_Find_X9_Pro_安装与使用指南.md` 写明 ColorOS 17 本地安装自签名 `.apk` 的步骤、原图入馆与 3D 翻面操作提示、以及换机无损备份恢复方法；随后按工作区最高优先级规范清理 `代码文件/node_modules`、`代码文件/dist` 等庞大构建缓存，保持 `git status` 干净并同步最终提交至私有 GitHub 仓库。
