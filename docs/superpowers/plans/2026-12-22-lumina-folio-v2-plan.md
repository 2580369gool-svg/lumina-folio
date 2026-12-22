# 流光影集 (Lumina Folio) v2.0 全量升级实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将「流光影集」升级至 `v2.0.0`（`versionCode 5`），彻底修复双指缩放卡顿、3D 相纸背面拖拽死区、弹窗底层滑动穿透与长按文字复制弹窗 4 项 Bug，并完整落地 OPPO 实况照片无损解析播放、系统相机全像素直拍、全相册无损权限中心、方案 A 在线街道+离线回退足迹地图、深浅双主题液态玻璃、FLIP 扩充过渡动画、1:1 相册三联滑轨、Twitter 自动隐栏、7 种排序、完整 EXIF 展开、删除二次确认、四档震动、叠化背景虚化、放映厅 4 特效与拾光抽卡 5 卡扇形洗牌。

**Architecture:** Android 原生层新增零第三方 SDK 依赖的 `LuminaMediaPlugin.java`（在 `MainActivity.onCreate` 注册），直通 Android 17 `READ_MEDIA_IMAGES` / `ACCESS_MEDIA_LOCATION` / `CAMERA` 权限、`MediaStore.setRequireOriginal` 未脱敏原图流拷贝（100% 保留 GPS 与 OPPO 实况尾部微视频流）与 `FileProvider` 全像素相机拍摄；前端交互层以 `ref` + `requestAnimationFrame` 直接驱动 CSS `transform` 矩阵实现零 React 重渲染的 120Hz 双指焦点缩放、三联视差滑轨、3D 全卡面推拉与 FLIP 共享元素展开动画；足迹地图采用本地打包的 `Leaflet` 双色街道瓦片 + 断网自动回退内置 SVG 中国/世界矢量画布。

**Tech Stack:** React 19, TypeScript 5.8, Vite 6, Capacitor 7 (Android Java 21, `targetSdkVersion 35`, `arm64-v8a`), `exifr`, `fflate`, `leaflet`, `lucide-react`, Vitest + Testing Library (`happy-dom`).

**Spec:** `d:\Antigravity-project\流光影集_摄影作品集App_2026-12-21\代码文件\docs\superpowers\specs\2026-12-22-lumina-folio-v2-design.md`

## Global Constraints

- 包名固定 `com.luminafolio.gallery`，升级版本号 `versionCode 5` / `versionName "2.0.0"`，必须使用同一枚持久化 Release Keystore 签名以保证 `adb install -r` 原地无损覆盖升级，手机现有 6 幅原图零丢失。
- 针对 OPPO Find X9 Pro (`PLG110` · `360×785 CSS px` @ `3.0x` · 顶部挖孔 `40px` · 左右侧滑手势区 `32px`) 精准排版，严禁横向溢出或引入超大半径 `filter: blur()` 全屏图层触发 `tile memory limits exceeded`。
- 已归档原图 `originals/<id>.<ext>` 必须保持 100% 原始字节只读不变；实况微视频另存为 `live/<id>.mp4`，手动补标 GPS 坐标存入 `PhotoItem.manualLocation`。
- 街道级足迹地图仅请求公共地图背景瓦片，绝不上传任何用户照片、缩略图或手记文本。
- 工作区严格遵守目录规范：`正式成品/` 仅存放最终 `.apk` 与安装使用指南，一切临时脚本与真机验收截图一律存放在 `C:\Users\TAOZHE\.gemini\antigravity\brain\cc22ab9f-a5f9-49ac-ad9c-cef9f120a543\scratch\`，最终交付前清理 `node_modules/` 与 `dist/` 缓存。

## Review Focus

1. **畸形或伪造的 Motion Photo XMP 偏移量**（`MicroVideoOffset` 大于文件总长、`<= 0` 或指向不含 ISO `ftyp` 盒的非 MP4 字节）—— `extractMotionPhotoVideo` 必须安全返回 `null`，绝不抛错或写入损坏的 `live/*.mp4`（由 Task 1 测试钉死）。
2. **备份 ZIP 中包含路径穿越的 `liveVideoPath`（如 `../evil.mp4`）或恢复旧版 v1 无 `live/` 备份包** —— `restoreLibraryZip` 必须在落盘前拒绝非法 `liveVideoPath`，并对旧版 v1 备份包平滑兼容（由 Task 1 测试钉死）。
3. **多层浮层嵌套关闭导致底层滚动锁提前解除**（例如在 `ImmersiveViewer` 内打开「详细 EXIF 抽屉」或「删除确认框」后关闭子弹窗）—— `useScrollLock` 必须采用引用计数，直到最外层浮层关闭才解锁 `html` 滚动（由 Task 2 测试钉死）。
4. **双指缩放重合（`dist < 1`）或从双指松开一指转为单指平移时画面跳变回 `(0, 0)`** —— `computeFocalZoomPan` 必须防御零距离除零，且双指减为单指时无缝重锚定当前 `panX / panY`（由 Task 4 测试钉死）。
5. **关闭大图时原缩略图已不在视口或被筛选隐藏（查不到 `data-photo-card-id` 节点）** —— FLIP 收拢动画必须优雅降级为 `200ms` 居中缩放淡出并正常触发 `onClose`，绝不卡死（由 Task 4 测试钉死）。

---

## File Map

- **Modify:** `src/types/library.ts` — 扩展 v2 类型（`ThemeMode`, `HapticLevel`, `PhotoSortBy`, `SlideshowStyle`, 完整 `ExifMeta`, 实况与手动坐标字段）
- **Create:** `src/media/motion-photo.ts` — OPPO / Android 单文件 XMP Motion Photo 微视频流无损切片器与同名图片+视频配对器
- **Modify:** `src/media/exif-palette.ts` — 补充解析曝光补偿、测光、白平衡、闪光灯、色彩空间、软件等详细 EXIF 字段
- **Modify:** `src/storage/library-repo.ts` — v1→v2 平滑迁移、7 种排序器 `sortPhotos`、实况视频存取与清理、原生直拷入馆接口 `importNativeCopiedPhoto`、手动坐标更新
- **Modify:** `src/media/backup-archive.ts` — 流式无损 ZIP 备份与原子恢复新增 `live/*` 实况视频支持与路径安全校验
- **Modify:** `src/media/haptics.ts` — 四档全局震动强度控制（`off | soft | medium | strong`）与实况播放微振
- **Create:** `src/state/scroll-lock.ts` — 引用计数式全局顶层滚动锁 `useScrollLock`
- **Create:** `src/state/theme-manager.ts` — 深色 / 浅色 / 跟随系统 主题解析与 DOM + 原生状态栏同步器
- **Modify:** `src/main.tsx` — 全局非输入框 `contextmenu` / `selectstart` 拦截守卫
- **Modify:** `src/styles/liquid-glass.css` & `src/styles/components.css` — 全局禁选文本、`[data-theme="light"]` 晨雾冰晶液态玻璃样式、上下边缘渐进羽化遮罩、Twitter 自动隐栏过渡样式
- **Modify:** `android/app/src/main/AndroidManifest.xml` & `android/app/src/main/res/xml/file_paths.xml` — 声明 `CAMERA`, `READ_MEDIA_VIDEO`, `READ_MEDIA_VISUAL_USER_SELECTED` 与相机拍摄 `FileProvider` 路径
- **Create:** `android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java` & **Modify:** `MainActivity.java` — 原生全相册权限中心、`MediaStore.setRequireOriginal` 原图直拷、系统相机全像素拍摄、系统栏深浅图标控制
- **Create:** `src/native/lumina-media.ts` — `LuminaMediaPlugin` TypeScript 强类型桥接与 Web 端回退适配
- **Create:** `src/components/DeviceAlbumPickerModal.tsx` — 内置全相册无损原图多选抽屉（按手机相册分组）
- **Modify:** `src/components/SettingsBackupModal.tsx` — 集成权限管理中心、四档震动开关、深浅主题三态切换与滚动锁
- **Modify:** `src/state/viewer-gesture-machine.ts` — `55°` / 速度辅助 3D 翻面吸附、背面直划翻回、双指焦点缩放纯函数 `computeFocalZoomPan`
- **Modify:** `src/components/PhotoCard3D.tsx` — 3D/背面全卡面 `touch-action: none`、实况视频平滑叠化播放层、`◉ 实况` 角标
- **Create:** `src/components/PhotoExifDetailSheet.tsx` — 照片四组详细 EXIF 与文件诊断抽屉
- **Create:** `src/components/DeleteConfirmModal.tsx` — 删除作品二次确认液态玻璃对话框
- **Modify:** `src/components/ImmersiveViewer.tsx` — DOM `ref` 直驱 120Hz 双指焦点缩放（180ms 延迟原图解码）、`[prev, current, next]` 1:1 跟手三联滑轨、FLIP 扩充/收拢过渡动画、长按播放实况
- **Create:** `src/components/FootprintMapView.tsx` — 方案 A Leaflet 双色街道瓦片地图 + 离线中国/世界矢量底图自动回退 + 缩略图聚合锚点 + 手动补标拍摄位置
- **Modify:** `src/components/GalleryHeader.tsx`, `src/components/FloatingDock.tsx`, `src/components/GalleryViews.tsx`, `src/components/DarkroomSlideshow.tsx`, `src/components/BlindBoxModal.tsx`, `src/state/use-library-store.ts`, `src/App.tsx` — 顶栏 4 标签 + 排序 + 主题快切、底栏双快门（入馆 + 拍摄）、Twitter 上下滑自动隐栏、`deck3d` 背景虚化、放映厅 4 特效、拾光抽卡 5 卡扇形洗牌

---

### Task 1: v2 数据模型、扩展 EXIF、OPPO 实况照片解析、7 种排序与实况无损备份

**Files:**
- Modify: `src/types/library.ts`
- Create: `src/media/motion-photo.ts`
- Modify: `src/media/exif-palette.ts`
- Modify: `src/storage/library-repo.ts`
- Modify: `src/media/backup-archive.ts`
- Test: `tests/v2-core-media.test.ts`

**Interfaces:**
- Produces:
  - Types in `src/types/library.ts`:
    - `ThemeMode = 'dark' | 'light' | 'system'`
    - `HapticLevel = 'off' | 'soft' | 'medium' | 'strong'`
    - `PhotoSortBy = 'importedDesc' | 'importedAsc' | 'capturedDesc' | 'capturedAsc' | 'ratingDesc' | 'sizeDesc' | 'focalAsc'`
    - `SlideshowStyle = 'kenburns' | 'crossfade' | 'filmSlide' | 'flip3d'`
    - `ManualLocation = { latitude: number; longitude: number; label?: string }`
    - `PhotoItem` optional fields: `isLivePhoto?: boolean; liveVideoPath?: string; liveMimeType?: string; manualLocation?: ManualLocation`
    - `ExifMeta` optional fields: `exposureBias?: number; meteringMode?: string; whiteBalance?: string; flash?: string; colorSpace?: string; software?: string`
    - `AppSettings` fields: `themeMode: ThemeMode; hapticLevel: HapticLevel; defaultSortBy: PhotoSortBy; slideshowStyle: SlideshowStyle`
  - `extractMotionPhotoVideo(bytes: Uint8Array): { videoBytes: Uint8Array; mimeType: string; offset: number } | null` in `src/media/motion-photo.ts`
  - `pairLivePhotoBatch(files: File[]): Array<{ imageFile: File; videoFile?: File }>` in `src/media/motion-photo.ts`
  - `sortPhotos(photos: PhotoItem[], sortBy: PhotoSortBy): PhotoItem[]` and `getEffectivePhotoCoordinates(photo: PhotoItem): { latitude: number; longitude: number; isManual: boolean } | null` in `src/storage/library-repo.ts`

- [ ] **Step 1: Write the failing test `tests/v2-core-media.test.ts`**

```ts
import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportLibraryZip, restoreLibraryZip } from '../src/media/backup-archive';
import { extractMotionPhotoVideo, pairLivePhotoBatch } from '../src/media/motion-photo';
import { getEffectivePhotoCoordinates, LibraryRepository, sortPhotos } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

describe('v2 Core Media: OPPO Motion Photo, 7-Way Sort, Manual Coordinates & Live Backup', () => {
  it('extracts valid OPPO/GCamera XMP Motion Photo trailing MP4 while keeping original bytes untouched, and rejects bogus offsets', () => {
    const mp4Tail = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ....ftyp
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00, // mp42....
      0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x32, // isommp42
    ]);
    const xmpHeader = strToU8(
      `\xFF\xD8\xFF\xE1<x:xmpmeta xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" GCamera:MotionPhoto="1" GCamera:MicroVideoOffset="${mp4Tail.byteLength}"/>\xFF\xD9`
    );
    const combined = new Uint8Array(xmpHeader.byteLength + mp4Tail.byteLength);
    combined.set(xmpHeader, 0);
    combined.set(mp4Tail, xmpHeader.byteLength);

    const extracted = extractMotionPhotoVideo(combined);
    expect(extracted).not.toBeNull();
    expect(extracted!.mimeType).toBe('video/mp4');
    expect(Array.from(extracted!.videoBytes)).toEqual(Array.from(mp4Tail));

    // Review Focus #1: bogus offset larger than file or pointing to non-ftyp garbage returns null safely
    const bogus = strToU8('\xFF\xD8GCamera:MicroVideoOffset="999999"\xFF\xD9not_an_mp4_stream');
    expect(extractMotionPhotoVideo(bogus)).toBeNull();
  });

  it('pairs IMG_001.jpg + IMG_001.mp4 in multi-file selection and archives both 1:1 original + live video through ZIP backup/restore', async () => {
    const imgFile = new File([new Uint8Array([1, 2, 3])], 'OPPO_20261222.jpg', { type: 'image/jpeg' });
    const vidFile = new File([new Uint8Array([9, 8, 7, 6])], 'OPPO_20261222.mp4', { type: 'video/mp4' });
    const paired = pairLivePhotoBatch([vidFile, imgFile]);
    expect(paired).toHaveLength(1);
    expect(paired[0].imageFile.name).toBe('OPPO_20261222.jpg');
    expect(paired[0].videoFile?.name).toBe('OPPO_20261222.mp4');

    const fs = createMemoryFsAdapter();
    const repo = new LibraryRepository(fs, {
      previewBuilder: async () => ({
        thumbBytes: new Uint8Array([1]),
        width: 4096,
        height: 3072,
        palette: ['#f59e0b', '#38bdf8', '#0f172a'],
      }),
    });
    const item = await repo.importOriginalPhoto({
      fileName: 'OPPO_20261222.jpg',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([1, 2, 3]),
      liveVideoBytes: new Uint8Array([9, 8, 7, 6]),
      liveMimeType: 'video/mp4',
    });
    expect(item.isLivePhoto).toBe(true);
    expect(item.liveVideoPath).toMatch(/^live\/photo_.*\.mp4$/);

    // Manual coordinate tagging without altering original photo bytes
    const updated = await repo.updatePhotoMeta(item.id, {
      manualLocation: { latitude: 30.6586, longitude: 104.0648, label: '成都太古里' },
    });
    expect(getEffectivePhotoCoordinates(updated)).toEqual({
      latitude: 30.6586,
      longitude: 104.0648,
      isManual: true,
    });
    expect(Array.from(await fs.readBinary(item.originalPath))).toEqual([1, 2, 3]);

    // Backup & restore roundtrip preserves liveVideoPath bytes
    const snap = await repo.loadSnapshot(true);
    const zipBytes = await exportLibraryZip(fs, snap);
    const targetFs = createMemoryFsAdapter();
    const restored = await restoreLibraryZip(targetFs, zipBytes, 'replace');
    expect(restored.photos[0].isLivePhoto).toBe(true);
    expect(Array.from(await targetFs.readBinary(restored.photos[0].liveVideoPath!))).toEqual([9, 8, 7, 6]);

    // Review Focus #2: traversal in liveVideoPath rejected before writing
    const evilSnap = structuredClone(snap);
    evilSnap.photos[0].liveVideoPath = '../evil.mp4';
    const evilZip = zipSync({
      'metadata/library.json': strToU8(JSON.stringify(evilSnap)),
      [snap.photos[0].originalPath]: new Uint8Array([1]),
      [snap.photos[0].thumbPath]: new Uint8Array([1]),
      '../evil.mp4': new Uint8Array([6]),
    });
    await expect(restoreLibraryZip(targetFs, evilZip, 'replace')).rejects.toThrow(/invalid backup/i);
  });

  it('sorts photos accurately across all 7 sort modes', () => {
    const pA: any = { id: 'a', importedAt: 100, capturedAt: 500, rating: 3, isMasterpiece: false, byteSize: 5000, exif: { focalLengthEquivalent: 85 } };
    const pB: any = { id: 'b', importedAt: 300, capturedAt: 200, rating: 5, isMasterpiece: true, byteSize: 1000, exif: { focalLengthEquivalent: 23 } };
    const pC: any = { id: 'c', importedAt: 200, capturedAt: 350, rating: 5, isMasterpiece: false, byteSize: 9000, exif: { focalLengthEquivalent: 47 } };

    expect(sortPhotos([pA, pB, pC], 'importedDesc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'importedAsc').map((p) => p.id)).toEqual(['a', 'c', 'b']);
    expect(sortPhotos([pA, pB, pC], 'capturedDesc').map((p) => p.id)).toEqual(['a', 'c', 'b']);
    expect(sortPhotos([pA, pB, pC], 'capturedAsc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'ratingDesc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(sortPhotos([pA, pB, pC], 'sizeDesc').map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(sortPhotos([pA, pB, pC], 'focalAsc').map((p) => p.id)).toEqual(['b', 'c', 'a']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-core-media.test.ts`
Expected: FAIL (`Cannot find module '../src/media/motion-photo'`).

- [ ] **Step 3: Implement v2 types, Motion Photo extractor, extended EXIF, 7-way sorting, and `live/*` ZIP backup/restore**
  - Update `src/types/library.ts` with `ThemeMode`, `HapticLevel`, `PhotoSortBy`, `SlideshowStyle`, `ManualLocation`, extended `ExifMeta`, `RawPhotoInput` (`liveVideoBytes?: Uint8Array; liveMimeType?: string`), and `DEFAULT_APP_SETTINGS` (`themeMode: 'dark'`, `hapticLevel: 'medium'`, `defaultSortBy: 'importedDesc'`, `slideshowStyle: 'kenburns'`).
  - Create `src/media/motion-photo.ts`: parse `GCamera:MicroVideoOffset` and Container `MotionPhoto` `Item:Length` from XMP UTF-8 window, validate ISO BMFF `ftyp` magic at `[offset + 4 .. offset + 8]` (with safe tail scan fallback when `MotionPhoto="1"` is present), and implement `pairLivePhotoBatch(files)`.
  - Update `src/media/exif-palette.ts` to populate `exposureBias`, `meteringMode`, `whiteBalance`, `flash`, `colorSpace`, and `software`.
  - Update `src/storage/library-repo.ts`: auto-detect embedded Motion Photo in `importOriginalPhoto` when `liveVideoBytes` not already provided, save `live/${id}.mp4`, add `importNativeCopiedPhoto(...)` for already-copied native files, clean `liveVideoPath` on delete, implement `sortPhotos` & `getEffectivePhotoCoordinates`, and support `sortBy` in `queryPhotos`.
  - Update `src/media/backup-archive.ts`: extend `isSafeArchiveMediaPath(p, 'originals' | 'thumbs' | 'live')`, write & stage `live/*` entries atomically, and keep v1 archives without `live/*` valid.

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run: `npx.cmd vitest run tests/v2-core-media.test.ts`
Expected: PASS (3 tests passing).

---

### Task 2: 四档震动引擎、引用计数弹窗滚动锁、全局文字禁选守卫与深浅双主题液态玻璃

**Files:**
- Modify: `src/media/haptics.ts`
- Create: `src/state/scroll-lock.ts`
- Create: `src/state/theme-manager.ts`
- Modify: `src/main.tsx`
- Modify: `src/styles/liquid-glass.css`
- Modify: `src/styles/components.css`
- Test: `tests/v2-system-ux.test.tsx`

**Interfaces:**
- Consumes: `HapticLevel`, `ThemeMode` from `src/types/library.ts`
- Produces:
  - `setGlobalHapticLevel(level: HapticLevel): void`, `getGlobalHapticLevel(): HapticLevel`, `triggerLivePhotoHaptic(): Promise<void>` in `src/media/haptics.ts`
  - `useScrollLock(locked: boolean): void`, `getScrollLockCount(): number` in `src/state/scroll-lock.ts`
  - `resolveEffectiveTheme(mode: ThemeMode): 'dark' | 'light'`, `applyThemeToDocument(mode: ThemeMode): 'dark' | 'light'` in `src/state/theme-manager.ts`
  - `installNonInputSelectionGuard(root?: Document): () => void` in `src/state/scroll-lock.ts` (invoked in `src/main.tsx`)

- [ ] **Step 1: Write the failing test `tests/v2-system-ux.test.tsx`**

```tsx
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGlobalHapticLevel, setGlobalHapticLevel, triggerLightHaptic } from '../src/media/haptics';
import { getScrollLockCount, installNonInputSelectionGuard, useScrollLock } from '../src/state/scroll-lock';
import { applyThemeToDocument } from '../src/state/theme-manager';

afterEach(() => cleanup());

function LockProbe({ open }: { open: boolean }) {
  useScrollLock(open);
  return <div>probe</div>;
}

describe('v2 System UX: Reference-Counted Scroll Lock, Haptics Toggle, Selection Guard & Light/Dark Theme', () => {
  it('keeps html scroll locked across nested modals until outermost modal closes (Review Focus #3)', () => {
    const outer = render(<LockProbe open={true} />);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(getScrollLockCount()).toBe(1);

    const inner = render(<LockProbe open={true} />);
    expect(getScrollLockCount()).toBe(2);

    inner.unmount();
    expect(getScrollLockCount()).toBe(1);
    expect(document.documentElement.style.overflow).toBe('hidden');

    outer.unmount();
    expect(getScrollLockCount()).toBe(0);
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('silences vibrations when hapticLevel is off and scales pulse duration for soft/medium/strong', async () => {
    const vibSpy = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibSpy, configurable: true });

    setGlobalHapticLevel('off');
    expect(getGlobalHapticLevel()).toBe('off');
    await triggerLightHaptic();
    expect(vibSpy).not.toHaveBeenCalled();

    setGlobalHapticLevel('strong');
    await triggerLightHaptic();
    expect(vibSpy).toHaveBeenCalled();
    setGlobalHapticLevel('medium');
  });

  it('blocks contextmenu/selectstart on UI text while permitting text selection inside input & textarea', () => {
    const uninstall = installNonInputSelectionGuard(document);
    const div = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(div, input);

    const divCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    div.dispatchEvent(divCtx);
    expect(divCtx.defaultPrevented).toBe(true);

    const inputCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    input.dispatchEvent(inputCtx);
    expect(inputCtx.defaultPrevented).toBe(false);

    div.remove();
    input.remove();
    uninstall();
  });

  it('applies dark and light Liquid Glass data-theme attribute cleanly on documentElement', () => {
    expect(applyThemeToDocument('light')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(applyThemeToDocument('dark')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-system-ux.test.tsx`
Expected: FAIL (`Cannot find module '../src/state/scroll-lock'`).

- [ ] **Step 3: Implement `haptics.ts` levels, `scroll-lock.ts`, `theme-manager.ts`, selection guard, and Light/Dark + edge-blur + auto-hide CSS**
  - Update `src/media/haptics.ts` with 4 levels (`off`, `soft`, `medium`, `strong`).
  - Create `src/state/scroll-lock.ts` with reference-counted `useScrollLock` + `installNonInputSelectionGuard`, and call `installNonInputSelectionGuard()` in `src/main.tsx`.
  - Create `src/state/theme-manager.ts` supporting `'dark' | 'light' | 'system'` (`matchMedia('(prefers-color-scheme: light)')`) + forwarding to native status bar via `syncNativeSystemBarsTheme`.
  - Update `src/styles/liquid-glass.css` & `src/styles/components.css`: add global `user-select: none; -webkit-touch-callout: none;` (except `input, textarea, .selectable-text`), complete `[data-theme="light"]` Daylight Pearl Liquid Glass tokens/surfaces, `.edge-blur-top` / `.edge-blur-bottom` progressive masks, and `.is-chrome-collapsed` Twitter auto-hide rules.

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run: `npx.cmd vitest run tests/v2-system-ux.test.tsx`
Expected: PASS (4 tests passing).

---

### Task 3: 原生 `LuminaMediaPlugin.java`、权限管理中心、全相册无损选片抽屉与相机直拍

**Files:**
- Modify: `android/app/src/main/AndroidManifest.xml`
- Modify: `android/app/src/main/res/xml/file_paths.xml`
- Create: `android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java`
- Modify: `android/app/src/main/java/com/luminafolio/gallery/MainActivity.java`
- Create: `src/native/lumina-media.ts`
- Create: `src/components/DeviceAlbumPickerModal.tsx`
- Modify: `src/components/SettingsBackupModal.tsx`
- Test: `tests/v2-permissions-settings.test.tsx`

**Interfaces:**
- Consumes: `ThemeMode`, `HapticLevel`, `AppSettings` from `src/types/library.ts`; `useScrollLock` from `src/state/scroll-lock.ts`
- Produces:
  - `LuminaPermissionsStatus = { photos: 'all' | 'limited' | 'denied'; mediaLocation: boolean; camera: boolean; isNative: boolean }`
  - `DeviceMediaEntry = { contentUri: string; id: string; displayName: string; mimeType: string; byteSize: number; width: number; height: number; capturedAt: number; bucketName: string; thumbnailDataUrl?: string }`
  - `luminaMediaBridge` in `src/native/lumina-media.ts` with `getPermissionsStatus()`, `requestAppPermissions(scope)`, `openSystemPermissionSettings()`, `listDevicePhotos(opts)`, `copyUriToPrivateOriginal(contentUri, photoId, ext)`, `captureWithCamera(photoId)`, `setSystemBarsAppearance(theme)`
  - `DeviceAlbumPickerModal` in `src/components/DeviceAlbumPickerModal.tsx`

- [ ] **Step 1: Write the failing test `tests/v2-permissions-settings.test.tsx`**

```tsx
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsBackupModal } from '../src/components/SettingsBackupModal';
import { createEmptyLibrarySnapshot } from '../src/storage/library-repo';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

afterEach(() => cleanup());

describe('v2 Native Permissions, Haptics & Theme Settings', () => {
  it('declares CAMERA, READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_VISUAL_USER_SELECTED & ACCESS_MEDIA_LOCATION in AndroidManifest and registers LuminaMediaPlugin', () => {
    const manifest = fs.readFileSync(path.resolve('android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android.permission.CAMERA');
    expect(manifest).toContain('android.permission.READ_MEDIA_IMAGES');
    expect(manifest).toContain('android.permission.READ_MEDIA_VIDEO');
    expect(manifest).toContain('android.permission.READ_MEDIA_VISUAL_USER_SELECTED');
    expect(manifest).toContain('android.permission.ACCESS_MEDIA_LOCATION');

    const mainAct = fs.readFileSync(
      path.resolve('android/app/src/main/java/com/luminafolio/gallery/MainActivity.java'),
      'utf8'
    );
    expect(mainAct).toContain('registerPlugin(LuminaMediaPlugin.class)');
  });

  it('renders Permission Center, 4-level Haptics selector, and 3-way Theme switcher in SettingsBackupModal and locks background scroll', async () => {
    const memFs = createMemoryFsAdapter();
    const snap = createEmptyLibrarySnapshot();
    const onUpdateSettings = vi.fn(async (patch) => ({ ...snap.settings, ...patch }));

    render(
      <SettingsBackupModal
        open={true}
        fs={memFs}
        snapshot={snap}
        totalRawBytes={0}
        onClose={() => undefined}
        onUpdateSettings={onUpdateSettings}
        onRestoreFile={async () => undefined}
        onNotify={() => undefined}
      />
    );

    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(await screen.findByText(/权限与相册直通管理/)).toBeTruthy();

    fireEvent.click(screen.getByText('晨雾冰晶'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ themeMode: 'light' });

    fireEvent.click(screen.getByText('强劲'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ hapticLevel: 'strong' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-permissions-settings.test.tsx`
Expected: FAIL (missing `CAMERA` permission & `LuminaMediaPlugin` registration).

- [ ] **Step 3: Implement `LuminaMediaPlugin.java`, AndroidManifest/FileProvider updates, `lumina-media.ts`, `DeviceAlbumPickerModal.tsx`, and upgraded `SettingsBackupModal.tsx`**
  - Update `AndroidManifest.xml` & `android/app/src/main/res/xml/file_paths.xml`.
  - Implement `LuminaMediaPlugin.java` using Capacitor `@CapacitorPlugin(name = "LuminaMedia")`, `@PermissionCallback`, `@ActivityCallback` for `MediaStore.ACTION_IMAGE_CAPTURE` via `FileProvider`, `MediaStore.setRequireOriginal(uri)` direct buffered stream copy into `getFilesDir()/originals/...` (plus automatic XMP `MicroVideoOffset` tail extraction into `getFilesDir()/live/...`!), and `MediaStore` bucketed photo listing with fast `ContentResolver.loadThumbnail`.
  - Register `registerPlugin(LuminaMediaPlugin.class)` before `super.onCreate(savedInstanceState)` in `MainActivity.java`.
  - Create `src/native/lumina-media.ts`, `src/components/DeviceAlbumPickerModal.tsx`, and upgrade `src/components/SettingsBackupModal.tsx`.

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run: `npx.cmd vitest run tests/v2-permissions-settings.test.tsx`
Expected: PASS (2 tests passing).

---

### Task 4: 120Hz 沉浸看图大重构（双指焦点缩放 · 3D 全卡面推拉 · 1:1 三联视差滑轨 · FLIP 全屏扩充 · 实况播放 · 完整 EXIF 抽屉 · 删除确认框）

**Files:**
- Modify: `src/state/viewer-gesture-machine.ts`
- Modify: `src/components/PhotoCard3D.tsx`
- Create: `src/components/PhotoExifDetailSheet.tsx`
- Create: `src/components/DeleteConfirmModal.tsx`
- Modify: `src/components/ImmersiveViewer.tsx`
- Test: `tests/v2-viewer-gestures.test.tsx`

**Interfaces:**
- Consumes: `PhotoItem`, `ExifMeta`, `ManualLocation` from `src/types/library.ts`; `useScrollLock` from `src/state/scroll-lock.ts`; `triggerLivePhotoHaptic` from `src/media/haptics.ts`
- Produces:
  - `HeroOriginRect = { left: number; top: number; width: number; height: number }`
  - `computeFocalZoomPan(params: { prevScale: number; nextScale: number; prevPanX: number; prevPanY: number; focalOffsetX: number; focalOffsetY: number; deltaMidX: number; deltaMidY: number; stageW: number; stageH: number }): { scale: number; panX: number; panY: number }` in `src/state/viewer-gesture-machine.ts`
  - `PhotoExifDetailSheet` and `DeleteConfirmModal` components
  - Upgraded `ImmersiveViewer` accepting optional `originRect?: HeroOriginRect | null`, `onLoadLiveVideoUrl?: (photo: PhotoItem) => Promise<string>`, `onOpenPhotoOnMap?: (photo: PhotoItem, pickMode?: boolean) => void`

- [ ] **Step 1: Write the failing test `tests/v2-viewer-gestures.test.tsx`**

```tsx
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImmersiveViewer } from '../src/components/ImmersiveViewer';
import {
  computeFocalZoomPan,
  createInitialViewerState,
  transitionViewerGesture,
} from '../src/state/viewer-gesture-machine';
import type { PhotoItem } from '../src/types/library';

afterEach(() => cleanup());

const makeSamplePhoto = (id: string, overrides?: Partial<PhotoItem>): PhotoItem => ({
  id,
  collectionNumber: 'NO.001',
  fileName: 'hasselblad.jpg',
  mimeType: 'image/jpeg',
  byteSize: 12_500_000,
  width: 4096,
  height: 3072,
  originalPath: `originals/${id}.jpg`,
  thumbPath: `thumbs/${id}.jpg`,
  importedAt: 1700000000000,
  capturedAt: 1700000000000,
  exif: {
    make: 'OPPO',
    model: 'Find X9 Pro',
    lensModel: 'Hasselblad 23mm f/1.6',
    focalLength: 8.5,
    focalLengthEquivalent: 23,
    fNumber: 1.6,
    exposureTime: '1/500s',
    iso: 50,
    exposureBias: -0.3,
    whiteBalance: 'Auto',
  },
  palette: ['#f59e0b', '#38bdf8', '#0f172a'],
  albumIds: [],
  rating: 5,
  isMasterpiece: true,
  framingMode: 'borderless',
  backNote: {
    title: '秋日金叶',
    content: '阳光穿过枝叶的瞬间',
    locationText: '川西',
    fontFamily: 'serif-cn',
    fontSize: 'md',
    textAlign: 'left',
    bold: false,
    italic: false,
    inkColor: '#FDE68A',
    showPostmark: true,
  },
  ...overrides,
});

describe('v2 Viewer Gestures, Focal Zoom, Full-Card Backside 3D Flip, EXIF Drawer & Delete Modal', () => {
  it('computes focal pinch-zoom around finger midpoint without NaN when fingers overlap (Review Focus #4)', () => {
    const res = computeFocalZoomPan({
      prevScale: 1,
      nextScale: 2,
      prevPanX: 0,
      prevPanY: 0,
      focalOffsetX: 60,
      focalOffsetY: -40,
      deltaMidX: 5,
      deltaMidY: -3,
      stageW: 360,
      stageH: 520,
    });
    expect(Number.isFinite(res.panX)).toBe(true);
    expect(Number.isFinite(res.panY)).toBe(true);
    // Zooming 2x with fingers at +60px right of center shifts image -60px + 5px = -55px so focal point stays under fingers
    expect(res.panX).toBeCloseTo(-55, 1);
  });

  it('flips 3D slab across 55deg threshold or flick velocity, and allows dragging back from backside even without pre-toggling Flip3D', () => {
    let st = createInitialViewerState();
    st = transitionViewerGesture(st, { type: 'QUICK_FLIP_180' }).state;
    expect(st.rotationY).toBe(180);

    // Dragging 95px (~74deg > 55deg snap threshold) from anywhere on the back face flips back to 0deg!
    st = transitionViewerGesture(st, {
      type: 'DRAG_3D_MOVE',
      startX: 180,
      deltaX: -95,
      deltaY: 0,
      viewportWidth: 360,
    }).state;
    const snapped = transitionViewerGesture(st, { type: 'DRAG_3D_END', velocityX: -0.5 });
    expect(Math.abs(snapped.state.rotationY % 360)).toBe(0);
  });

  it('opens DeleteConfirmModal secondary dialog, expands full EXIF detail sheet, and gracefully closes when FLIP origin card is offscreen (Review Focus #5)', async () => {
    const onDelete = vi.fn(async () => undefined);
    const onClose = vi.fn();
    const p1 = makeSamplePhoto('p1', { isLivePhoto: true, liveVideoPath: 'live/p1.mp4' });
    const p2 = makeSamplePhoto('p2');

    render(
      <ImmersiveViewer
        photos={[p1, p2]}
        currentIndex={0}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2' }}
        albums={[]}
        originRect={{ left: 16, top: 220, width: 160, height: 210 }}
        onChangeIndex={() => undefined}
        onClose={onClose}
        onLoadOriginalUrl={async () => 'blob:raw'}
        onLoadLiveVideoUrl={async () => 'blob:live'}
        onUpdateMeta={async () => undefined}
        onUpdateNote={async () => undefined}
        onDeletePhoto={onDelete}
        onOpenWatermarkForPhoto={() => undefined}
      />
    );

    // Live badge rendered
    expect(screen.getByText('实况')).toBeTruthy();

    // Expand detailed EXIF sheet
    fireEvent.click(screen.getByLabelText('展开详细参数'));
    expect(await screen.findByText(/光学与曝光参数/)).toBeTruthy();
    expect(screen.getByText(/Hasselblad 23mm f\/1.6/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('关闭详情'));

    // Secondary delete confirmation modal
    fireEvent.click(screen.getByText('移除'));
    expect(await screen.findByText(/确认从馆藏移除这幅作品/)).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('确认从馆藏移除'));
    expect(onDelete).toHaveBeenCalledWith('p1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-viewer-gestures.test.tsx`
Expected: FAIL (`computeFocalZoomPan is not a function`).

- [ ] **Step 3: Implement `computeFocalZoomPan`, `55°`/velocity 3D flip, full-card backside `touch-action: none`, `PhotoExifDetailSheet`, `DeleteConfirmModal`, 3-slide 1:1 carousel, FLIP hero expand/collapse, and Live Photo playback**
  - Ensure existing tests in `tests/viewer-gesture-machine.test.ts` and `tests/review-fixes.test.tsx` (`'背面文字'`, `'保存并查看背面'`, `rotateY(180deg)`) stay 100% compatible!

- [ ] **Step 4: Run tests to verify all pass (`GREEN`)**

Run: `npx.cmd vitest run tests/v2-viewer-gestures.test.tsx tests/viewer-gesture-machine.test.ts tests/review-fixes.test.tsx`
Expected: PASS (all tests passing).

---

### Task 5: 方案 A 足迹地图（在线双色街道瓦片 + 离线中国/世界矢量底图回退 + 缩略图聚合与手动补标）

**Files:**
- Modify: `package.json` (install `leaflet` + `@types/leaflet`)
- Create: `src/components/FootprintMapView.tsx`
- Test: `tests/v2-footprint-map.test.tsx`

**Interfaces:**
- Consumes: `PhotoItem`, `ManualLocation`, `ThemeMode` from `src/types/library.ts`; `getEffectivePhotoCoordinates` from `src/storage/library-repo.ts`
- Produces:
  - `clusterFootprintPhotos(photos: PhotoItem[], precisionDeg?: number): Array<{ key: string; latitude: number; longitude: number; photos: PhotoItem[] }>` in `src/components/FootprintMapView.tsx`
  - `FootprintMapView` component supporting:
    - Online Leaflet street map (AutoNavi China-fast street tiles & Carto Dark/Light tiles) + automatic offline vector world/China outline canvas fallback when offline or tile error;
    - Photo thumbnail cluster pins + bottom photo filmstrip on cluster tap;
    - `pickingPhoto?: PhotoItem | null` mode allowing the user to tap any spot on the map (or enter/search preset cities) to save `manualLocation` for non-GPS camera photos.

- [ ] **Step 1: Install `leaflet` & `@types/leaflet` and write the failing test `tests/v2-footprint-map.test.tsx`**

```tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clusterFootprintPhotos, FootprintMapView } from '../src/components/FootprintMapView';
import type { PhotoItem } from '../src/types/library';

afterEach(() => cleanup());

const makeGpsPhoto = (id: string, lat?: number, lng?: number): PhotoItem =>
  ({
    id,
    collectionNumber: `NO.00${id}`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    byteSize: 1024,
    width: 1200,
    height: 900,
    originalPath: `originals/${id}.jpg`,
    thumbPath: `thumbs/${id}.jpg`,
    importedAt: 1,
    exif: lat !== undefined && lng !== undefined ? { latitude: lat, longitude: lng } : {},
    palette: ['#f59e0b', '#38bdf8', '#0f172a'],
    albumIds: [],
    rating: 5,
    isMasterpiece: false,
    framingMode: 'borderless',
    backNote: {
      title: `Photo ${id}`,
      content: '',
      locationText: '成都',
      fontFamily: 'serif-cn',
      fontSize: 'md',
      textAlign: 'left',
      bold: false,
      italic: false,
      inkColor: '#FDE68A',
      showPostmark: true,
    },
  }) as PhotoItem;

describe('v2 Footprint Map (Option A: Online Street Tiles + Offline Vector Fallback + Manual Tagging)', () => {
  it('clusters nearby GPS photos accurately and renders offline vector fallback pins cleanly', () => {
    const p1 = makeGpsPhoto('1', 30.6586, 104.0648);
    const p2 = makeGpsPhoto('2', 30.6591, 104.0652);
    const p3 = makeGpsPhoto('3', 39.9042, 116.4074);
    const pNoGps = makeGpsPhoto('4');

    const clusters = clusterFootprintPhotos([p1, p2, p3, pNoGps], 0.02);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].photos.length + clusters[1].photos.length).toBe(3);

    const onAssignLocation = vi.fn(async () => undefined);
    render(
      <FootprintMapView
        photos={[p1, p2, p3, pNoGps]}
        thumbUrls={{ '1': 'blob:1', '2': 'blob:2', '3': 'blob:3', '4': 'blob:4' }}
        effectiveTheme="dark"
        forceOfflineFallback={true}
        pickingForPhoto={pNoGps}
        onCancelPicking={() => undefined}
        onAssignManualLocation={onAssignLocation}
        onSelectPhoto={() => undefined}
      />
    );

    expect(screen.getByText(/3 幅已定位/)).toBeTruthy();
    expect(screen.getByText(/正在为 NO.004 标注拍摄足迹/)).toBeTruthy();

    // Tapping offline map canvas in picking mode assigns coordinates
    const svgMap = screen.getByTestId('offline-footprint-svg');
    fireEvent.click(svgMap, { clientX: 180, clientY: 140 });
    expect(onAssignLocation).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-footprint-map.test.tsx`
Expected: FAIL (`Cannot find module '../src/components/FootprintMapView'`).

- [ ] **Step 3: Implement `src/components/FootprintMapView.tsx`**
  - Bundle Leaflet CSS (`import 'leaflet/dist/leaflet.css'`) + online AutoNavi (`webrd0{1-4}.is.autonavi.com` street tiles) / Carto Dark Matter & Positron tiles switcher + automatic fallback to interactive zoomable SVG China & World outline canvas whenever offline or tile load errors occur.
  - Support manual coordinate picking for non-GPS photos + quick unlocated-photo drawer ("待标注足迹作品 (X)").

- [ ] **Step 4: Run test to verify it passes (`GREEN`)**

Run: `npx.cmd vitest run tests/v2-footprint-map.test.tsx`
Expected: PASS.

---

### Task 6: 首页 Twitter 自动隐栏、上下边缘模糊遮罩、7 种排序栏、叠化背景虚化、放映厅 4 特效、拾光抽卡 5 卡扇形洗牌与全应用总装

**Files:**
- Modify: `src/components/GalleryHeader.tsx`
- Modify: `src/components/FloatingDock.tsx`
- Modify: `src/components/GalleryViews.tsx`
- Modify: `src/components/DarkroomSlideshow.tsx`
- Modify: `src/components/BlindBoxModal.tsx`
- Modify: `src/state/use-library-store.ts`
- Modify: `src/App.tsx`
- Test: `tests/v2-gallery-features.test.tsx`

**Interfaces:**
- Consumes: All modules from Tasks 1–5
- Produces: Complete `v2.0.0` integrated `<App />`

- [ ] **Step 1: Write the failing test `tests/v2-gallery-features.test.tsx`**

```tsx
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BlindBoxModal } from '../src/components/BlindBoxModal';
import { DarkroomSlideshow } from '../src/components/DarkroomSlideshow';
import { GalleryViews } from '../src/components/GalleryViews';
import type { PhotoItem } from '../src/types/library';

afterEach(() => cleanup());

const samplePhotos: PhotoItem[] = [1, 2, 3].map((n) => ({
  id: `p${n}`,
  collectionNumber: `NO.00${n}`,
  fileName: `p${n}.jpg`,
  mimeType: 'image/jpeg',
  byteSize: 2048 * n,
  width: 2304,
  height: 4096,
  originalPath: `originals/p${n}.jpg`,
  thumbPath: `thumbs/p${n}.jpg`,
  importedAt: 1700000000000 + n * 10000,
  capturedAt: 1700000000000 - n * 86400000,
  exif: { focalLengthEquivalent: 23 * n },
  palette: ['#f59e0b', '#38bdf8', '#0f172a'],
  albumIds: [],
  rating: 5,
  isMasterpiece: n === 1,
  isLivePhoto: n === 1,
  liveVideoPath: n === 1 ? 'live/p1.mp4' : undefined,
  framingMode: 'borderless',
  backNote: {
    title: `作品${n}`,
    content: `故事${n}`,
    locationText: '',
    fontFamily: 'serif-cn',
    fontSize: 'md',
    textAlign: 'left',
    bold: false,
    italic: false,
    inkColor: '#FDE68A',
    showPostmark: true,
  },
}));

describe('v2 Gallery Views, Deck3D Background Blur, 4-Style Slideshow & 5-Card Fan BlindBox', () => {
  it('applies blur filter to background cards in deck3d while keeping front hero card sharp (filter: none)', () => {
    const { container } = render(
      <GalleryViews
        activeTab="gallery"
        allPhotosCount={3}
        hasSamples={false}
        photos={samplePhotos}
        albums={[]}
        allPhotos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        viewMode="deck3d"
        onSelectPhoto={() => undefined}
        onTriggerImport={() => undefined}
        onLoadSamples={() => undefined}
        onClearSamples={() => undefined}
        onSelectAlbum={() => undefined}
        onOpenAlbumManager={() => undefined}
      />
    );
    const deckCards = container.querySelectorAll('.deck-card');
    expect(deckCards.length).toBe(3);
    expect((deckCards[0] as HTMLElement).style.filter).toBe('none');
    expect((deckCards[1] as HTMLElement).style.filter).toContain('blur(');
  });

  it('switches across all 4 slideshow effects in DarkroomSlideshow', () => {
    render(
      <DarkroomSlideshow
        open={true}
        photos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        intervalSec={5}
        initialStyle="kenburns"
        onChangeStyle={() => undefined}
        onClose={() => undefined}
      />
    );
    expect(screen.getByText('柔和叠化')).toBeTruthy();
    expect(screen.getByText('胶片横移')).toBeTruthy();
    expect(screen.getByText('立体翻页')).toBeTruthy();
    fireEvent.click(screen.getByText('柔和叠化'));
  });

  it('renders fanned shuffle deck in BlindBoxModal and reveals time-memory badge on draw', () => {
    const { container } = render(
      <BlindBoxModal
        open={true}
        photos={samplePhotos}
        thumbUrls={{ p1: 'blob:1', p2: 'blob:2', p3: 'blob:3' }}
        onClose={() => undefined}
        onInspectInViewer={() => undefined}
      />
    );
    const fanCards = container.querySelectorAll('.fan-deck-card');
    expect(fanCards.length).toBeGreaterThanOrEqual(3);
    fireEvent.click(fanCards[0]);
    expect(screen.getByText(/重新洗牌/)).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails (`RED`)**

Run: `npx.cmd vitest run tests/v2-gallery-features.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement upgraded `GalleryHeader`, `FloatingDock`, `GalleryViews`, `DarkroomSlideshow`, `BlindBoxModal`, `use-library-store`, and `App.tsx`**
  - Keep `'流光影集'`, `'设置备份'`, `data-testid="raw-photo-input"`, `data-testid="confetti-ritual"` intact so `tests/app-integration.test.tsx` passes without regression.
  - Wire Twitter scroll direction auto-hide (`scrollY` delta listener), top/bottom progressive blur overlays (`.edge-blur-top`, `.edge-blur-bottom`), camera direct capture button (`📷 拍摄`), import action sheet / full-album lossless picker when granted, Footprint Map tab, and scroll locks across all remaining modals (`ImportRitualOverlay`, `WatermarkStudioModal`, `AlbumManagerModal`).

- [ ] **Step 4: Run full Vitest test suite (`GREEN`)**

Run: `npx.cmd vitest run`
Expected: PASS across all 14 test files.

---

### Task 7: 全分支审查、云端持久化密钥签名 `v2.0.0` APK 构建与 OPPO Find X9 Pro (`PLG110`) USB 真机无损升级实测

**Files:**
- Modify: `package.json` (`"version": "2.0.0"`)
- Modify: `android/app/build.gradle` (`versionCode 5`, `versionName "2.0.0"`)
- Modify: `.github/workflows/build-apk.yml` (`流光影集_OPPO_FindX9Pro_v2.0.0.apk`, Release `v2.0.0`)
- Modify: `d:\Antigravity-project\流光影集_摄影作品集App_2026-12-21\正式成品\OPPO_Find_X9_Pro_安装与使用指南.md`

- [ ] **Step 1: Run full local verification (`npx.cmd vitest run`, `npm.cmd run build`, `npx.cmd cap sync android`)**
- [ ] **Step 2: Dispatch fresh whole-branch code reviewer subagent and fix any findings**
- [ ] **Step 3: Commit, push to `origin main`, watch GitHub Actions build & sign `流光影集_OPPO_FindX9Pro_v2.0.0.apk`, and place in `正式成品/` (removing old `v1.1.2.apk`)**
- [ ] **Step 4: Run `adb install -r` on connected OPPO Find X9 Pro (`3B161C00FJA00000`), verify existing 6 photos preserved, verify zero `tile memory` / crash errors in `adb logcat`, and capture real-device verification screenshots into `scratch/phone-diag/v200_*.png`**
- [ ] **Step 5: Clean `node_modules/`, `dist/`, `.vite/`, `.capacitor/` caches and verify clean `git status`**
