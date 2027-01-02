# 流光影集 (Lumina Folio) 开发日志与避坑经验

> 按日期倒序记录核心功能落地、涉及文件与真机实测验证过的避坑经验。每次功能迭代或 Bug 修复经用户确认后，须同步追加本文件。

---

## 已验证避坑经验（高频踩坑红线）

1. **深浅主题切换（120Hz Android WebView）**
   - **禁止**使用 `document.startViewTransition` + `clip-path: circle()`（3.0x 分辨率截图与逐帧裁切会让 120Hz 跌至 15–25fps）。
   - **禁止**在 `document.body` 上铺全屏顶层遮罩层（`z-index: 95`），否则切换瞬间会压暗或泛白展厅照片。
   - **禁止**对带 `backdrop-filter` / `box-shadow` 的顶栏、底栏、玻璃胶囊做 `background-color / color / border-color / box-shadow` CSS 过渡（既逐帧重算毛玻璃掉帧，又在 50% 插值时出现模糊脏灰）。
   - **正确做法**：最底层（`z-index: 0`）放静态 `.ambient-theme-dark` + 独立合成层 `.ambient-theme-light`（`transform: translateZ(0)`）仅做 280ms 纯 GPU `opacity` 呼吸过渡；文字/边框/玻璃壳层瞬切；`StatusBar` 延至下一 `requestAnimationFrame` 异步同步；设置持久化防抖延后，且 `updateSettings` 仅替换 `settings` 保持 `photos`/`albums` 引用不变，搭配 `App.tsx` `useCallback` 稳定回调确保 152+ 张照片 0 次 React 重渲染。
2. **原生相册缩略图与大图传输（零 Base64 铁律）**
   - **禁止**把大图或批量缩略图转成 Base64 经 Capacitor JSON Bridge 传给 JS（导致 OOM、主线程反序列化卡死与慢加载）。
   - **正确做法**：原图与缩略图由 `LuminaMediaPlugin.java` 写入应用缓存目录（4 线程并发 + 原子写 + LRU 上限淘汰），返回 `file://` URI 后由 `Capacitor.convertFileSrc` 零拷贝直出。
3. **实况照片 `<video>` 播放与竞态防护**
   - WebView 默认会给空帧或无控制属性的视频画播放图标：必须不传 `controls` 和 `poster`，补齐 `playsInline`、`webkit-playsinline="true"`、`disablePictureInPicture`、`controlsList="nodownload noplaybackrate nofullscreen"`，并在 CSS 中隐藏所有 `video::-webkit-media-controls*`。
   - 切图与后台恢复必须保留 `activePhotoIdRef` 竞态拦截与 `visibilitychange` 自动暂停，播完/关页及时释放临时缓存与 `revokeObjectURL`。
4. **滚动锁定、吸顶栏与 CSS `contain` 边界**
   - `useScrollLock` 只能锁 `document.documentElement.style.overflow = 'hidden'`，**绝不锁 `document.body`**，否则 `GalleryHeader` 的 `position: sticky` 会错位跳出。
   - `#root` 必须保持 `overflow: visible`；`.deck-stage` **严禁**添加 `contain: paint`（会裁切 3D 透视叠化卡片）；列表网格子项（`.masonry-card` / `.spectrum-cell` / `.contact-cell`）启用 `contain: layout style paint` + `content-visibility: auto`，网格父容器仅加 `contain: layout style`。
5. **大图 Hero 过渡与圆角一致性**
   - 避免额外克隆替身层导致缩放结束瞬间闪跳；改用单轨 GPU FLIP 矩阵、统一 14px 圆角与反向圆角补偿，开闭期间立刻隐藏相邻轨道。
6. **国内网络应用内 OTA 更新**
   - 公共 GitHub 镜像节点易失效、限速滴水或返回 HTML 错误页，且部分 CDN 返回分块流（`Content-Length == -1`）会导致进度锁死。
   - **正确做法**：下载前并发对候选源发起 `Range: bytes=0-65535` 探测并校验前 4 字节 ZIP/APK 魔数 `50 4B 03 04` 按速度排序；透传 `expectedSize` 兜底总大小；每 250ms 定时推送已下字节与实时网速；拉流满 5 秒均速 `< 80 KB/s` 自动熔断换源；写盘完成后再次校验 `> 1MB` + 魔数；支持中途取消与跳转系统浏览器。
7. **Android Java 原生插件与 CI 编译细节**
   - `MainActivity.java` 中 `registerPlugin(LuminaMediaPlugin.class)` 必须在 `super.onCreate()` 之前。
   - Java lambda 捕获局部变量须为 effectively final；Capacitor `PluginCall` 读取大整数使用 `getDouble` 转换以兼容全版本；`ExifInterface` 优先使用标准兼容标签字符串；`styles.xml` 关闭 `android:forceDarkAllowed` 防止 ColorOS 强制反色破坏浅色玻璃质感。
8. **大图切图环境光背景过渡（杜绝“跳动两下”）**
   - **禁止**把半透明径向渐变直接叠在旧半透明层上淡入，再于动画结束时通过 `setTimeout` 把 `overlay` 搬回 `base` 并卸载上层（半透明叠加导致色浓翻倍，结束卸载旧层导致亮度瞬间跌落形成“第二下猛跳”；单层 `rAF` 也容易在 WebView 合并首帧造成“第一下瞬跳”）。
   - **正确做法**：永久挂载固定双槽位（`Slot 0 / Slot 1`）并用 Direct-DOM ref 乒乓轮换（双层 `rAF` 锁定 `opacity: 0` 首帧后做 `350ms cubic-bezier(0.22, 1, 0.36, 1)` 纯 GPU 过渡，结束后绝不搬运或卸载）；`local` 大图/放映模式下槽位自带不透明主题底色 `var(--bg-obsidian)` 实现精确线性覆盖，首页展厅模式则双槽位同步交叉淡入淡出以保留底层 `.ambient-theme-light` 的 280ms 主题呼吸。

---

## 变更日志（按日期倒序）

### 2027-01-02（`v2.2.2` / `versionCode 14`：5 张实拍样片、默认浅色、通用 Android 适配与看图详情/圆角/胶囊输入精修）
- **体验样片升级、通用 Android 适配与 `v2.2.2` 发版**
  - **5 张实拍样片替换**：将原 Canvas 绘制的 3 张样片替换为 5 张精选实拍摄影图（`public/samples/sample-01.jpg ~ sample-05.jpg`），按需读取并附带多焦段模拟 EXIF 与背面手记；同步空展厅按钮与加载提示文案为「5 张样片」。
  - **默认浅色模式 & 精简设置页**：`DEFAULT_APP_SETTINGS.themeMode`、`App.tsx`、`index.html`、`MainActivity.java` 与 `styles.xml` 冷启动默认切至晨雾冰晶浅色（兼容老用户已保存的深色设置）；移除设置页「外观」切换区，只留首页右上角深浅一键切换；将「展厅标题与署名」改造为双胶囊输入 + 暖金保存胶囊样式，并将默认署名/副标题更新为 `摄影馆藏` / `Photography`。
  - **去 OPPO 专属限定**：清理应用文案、相机兜底文件名、工程说明及 CI 产物命名（改为 `流光影集_Android_v2.2.2.apk`），保留底层 Android 全面屏侧滑保护与动态照片兼容解析。
  - **浅色模式控件与边缘渐进模糊优化**：为相册入馆大图预览浮层新增主题无关高对比暗色玻璃类（`.picker-preview-pill` / `.picker-preview-bar`），彻底修复浅色模式下顶栏黑底黑字与底栏白底白字；补充 `:root[data-theme='light'] .switch` 轨道与滑块阴影；将 `.edge-blur-top` / `.edge-blur-bottom` 调整为紧凑通透的液态玻璃渐进模糊。
  - **看图详情卡顿/首点无响应 & 返回圆角跳动修复**：移除 `PhotoExifDetailSheet` 内部 3 块冗余 `backdrop-filter: blur(18px)`（改用零模糊 `.sheet-card`）且关闭态延迟渲染内部列表；扩大「详情」热区与参数行点击穿透（`.plaque-exif-parts { pointer-events: none }`）并在 `SpringSheet` 增加 160ms 遮罩幽灵点击防误关保护；在 `ImmersiveViewer` 进出 FLIP 过渡中恢复按卡片真实圆角与 `sx/sy` 计算的椭圆 `border-radius` 反向补偿，彻底消除返回展厅瞬间圆角跳动；统一递增版本至 `v2.2.2`（`versionCode 14`）。
  - **涉及文件**：`public/samples/sample-01..05.jpg`、`src/media/sample-artworks.ts`、`src/components/GalleryViews.tsx`、`src/state/use-library-store.ts`、`src/types/library.ts`、`src/App.tsx`、`src/components/SettingsBackupModal.tsx`、`src/components/DeviceAlbumPickerModal.tsx`、`src/components/PhotoExifDetailSheet.tsx`、`src/components/ImmersiveViewer.tsx`、`src/motion/spring.tsx`、`src/styles/components.css`、`src/styles/liquid-glass.css`、`index.html`、`android/.../MainActivity.java`、`android/.../LuminaMediaPlugin.java`、`android/.../styles.xml`、`android/app/build.gradle`、`src/state/app-updater.ts`、`src/native/lumina-media.ts`、`package.json`、`README.md`、`.github/workflows/build-apk.yml`、`tests/v2-permissions-settings.test.tsx`。

### 2026-12-30（`v2.2.0` / `versionCode 12` 正式发版：全新流光钛金图标、首图防掉帧与全套交互精修）
- **正式递增至 `v2.2.0`（`versionCode 12`）并收口本轮全部体验升级**
  - **安全移除底栏三页交叉叠化切换**：删除 `TabPageTransition.tsx` 及 `.tab-pane-*` 样式，恢复展厅 / 光影色谱 / 设置的简洁原生切页（完整保留首图展开防掉帧、`PhotoCard3D` 延迟背面 DOM 与异步解码、冷启动后台提色延迟与看图暂停等全部 120Hz 性能优化）。
  - **全新流光钛金 App 图标与启动页**：集成由 `assets/icon-master.jpeg` 生成的全套拉丝香槟钛金超椭圆自适应图标（`mipmap-*`、`mipmap-anydpi-v26`、`drawable-nodpi/ic_splash_logo.png`、`public/app-icon.png`），`scripts/generate-icons.mjs` 升级为 CI 图标完整性校验门禁。
  - **版本与发版同步**：统一递增 `package.json`、`android/app/build.gradle`、`app-updater.ts`、`SettingsBackupModal.tsx` 与 `.github/workflows/build-apk.yml` 至 `v2.2.0`（`versionCode 12`）。

### 2026-12-30（`v2.1.2` 持续迭代：首图点击 120Hz 零掉帧与全局流畅度升级）
- **修复展厅冷启动点击首张照片明显掉帧 + 复刻录屏丝滑底栏切页过渡**（版本号暂维持 `v2.1.2` / `versionCode 11` 待真机验收后决定）
  - **首图展开掉帧根治**：移除 `ImmersiveViewer` FLIP 展开/关闭期间的非合成属性 `border-radius` 逐帧软件重绘，改为纯 GPU `transform`/`opacity`（动画期按需挂载 `will-change` 结束后释放）；将顶底毛玻璃栏浮现延后至 FLIP 尾段（`210ms`）消除中段重渲染抢帧；展开 300ms 期间 `PhotoCard3D` 延迟挂载 3D 背面整套 DOM 并补齐 `decoding="async"` 与 `React.memo`；`App.tsx` 后台 48×48 提色批次延迟 `1.5s` 启动且看图期间自动暂停；`edge-blur-top/bottom` 改为瞬隐避免双层毛玻璃淡出重算。
  - **底栏三页保活交叉叠化切换**：新增 `src/components/TabPageTransition.tsx`，对「展厅」「光影色谱」「设置」三页实行 Keep-Alive 保活（展厅 150+ 照片永不卸载、独立记忆滚动位置、重复点击展厅平滑回顶），切换时离场页冻结原滚动偏移做 180ms 纯 GPU 淡出微缩、进场页同步做 230ms 交叉淡入舒展，落地后清空 `transform` 保住吸顶顶栏与拖拽坐标。
  - **涉及文件**：`src/components/TabPageTransition.tsx`、`src/components/ImmersiveViewer.tsx`、`src/components/PhotoCard3D.tsx`、`src/components/SettingsBackupModal.tsx`、`src/components/SpectrumWallView.tsx`、`src/components/GalleryViews.tsx`、`src/App.tsx`、`src/styles/components.css`、`src/styles/liquid-glass.css`。

### 2026-12-30（`v2.1.2` 持续迭代：全屏设置页、取景印相保存对勾回弹与 dnd-kit 策展拖拽排序）
- **三大体验升级（版本号仍暂维持 `v2.1.2` / `versionCode 11` 待全量完成后统一升级）**
  - **设置页全屏化**：移除 `SettingsBackupModal` 的 `SpringModal` 遮罩与滚动锁，重构为与「展厅」「光影色谱」同级的全屏页面 `SettingsPageView`（保留 `SettingsBackupModal` 导出别名兼容），`FloatingDock` 底部常驻切换，支持返回键回展厅。
  - **取景印相保存对勾回弹**：`ViewfinderStudioModal` 导出按钮升级为 `AnimatePresence` + `m.button` 弹簧微交互，导出成功瞬间触发翠绿高光态与对勾旋转回弹 + 双拍震动，2.2s 后柔和恢复。
  - **dnd-kit Android 触屏拖拽修复**：传感器由冲突的 `PointerSensor + TouchSensor` 改为互斥的 `MouseSensor + TouchSensor`（防止触屏双触发互相取消拖拽）；`AlbumCurateGrid` 移除带 `transform` 的 `.anim-reveal` 并将 `<DragOverlay>` 通过 `createPortal(..., document.body)` 挂载消除 `position: fixed` 坐标下移错位；`AlbumManagerModal` 抓手扩大至 `36×40px` 并采用 `delay: 0` 即时拖动。
  - **dnd-kit 策展拖拽排序**：安装 `@dnd-kit/core` / `@dnd-kit/sortable` / `@dnd-kit/utilities`；`Album` 新增向后兼容字段 `photoOrder?: string[]`；`AlbumManagerModal` 支持抓手/长按拖拽调整专题顺序；专题内新增「排序」模式切换至 `AlbumCurateGrid`（3 列带序号徽章 + 长按 160ms 拖拽 + `DragOverlay` 悬浮预览），松手自动持久化并应用于专题展厅；新增 `tests/dnd-curation-and-ux.test.tsx`。
  - **涉及文件**：`src/components/SettingsBackupModal.tsx`、`src/components/ViewfinderStudioModal.tsx`、`src/components/AlbumCurateGrid.tsx`、`src/components/AlbumManagerModal.tsx`、`src/components/GalleryHeader.tsx`、`src/components/GalleryViews.tsx`、`src/components/SpectrumWallView.tsx`、`src/App.tsx`、`src/types/library.ts`、`src/storage/library-repo.ts`、`src/state/use-library-store.ts`、`src/styles/components.css`、`tests/v2-permissions-settings.test.tsx`、`tests/dnd-curation-and-ux.test.tsx`。

### 2026-12-30（`v2.1.2` 持续迭代：NumberFlow 摄影 EXIF 滚轮表盘与等宽数字动画）
- **修复大图切图时 NumberFlow 与 Motion 叠加导致的 120Hz 掉帧卡顿**
  - **根因**：1）`ImmersiveViewer` 底部 `.exif-plaque-compact.lg-surface` 带 `backdrop-filter: blur(18px)`，内部叠加 `<NumberFlowGroup>` 同步 `getBoundingClientRect()` 强制回流 + `willChange` 在 Shadow DOM 爆出十余个独立合成层，恰逢切图关键帧与环境光过渡引发毛玻璃逐帧重栅格化；2）切图调用 `setViewerPhotoId` 触发 `App` 重渲染，未 `memo` 化的 `FloatingDock` / `GalleryHeader` 携带 `motion` `layoutId` 跟着重复投影快照。
  - **改动**：移除 `RollingNumber` 上的 `willChange` 并收紧滚轮至 260ms；看图器 EXIF 去掉 `NumberFlowGroup`、改用 `isolate` + `.plaque-exif-parts` `contain: layout style` + 75ms 切图防抖（连划零触发，停稳后优雅滚动）；`FloatingDock` / `GalleryHeader` 加上 `React.memo` 并在 `App.tsx` 稳定化所有回调。
  - **涉及文件**：`src/components/RollingNumber.tsx`、`src/components/ImmersiveViewer.tsx`、`src/components/FloatingDock.tsx`、`src/components/GalleryHeader.tsx`、`src/App.tsx`、`src/styles/components.css`。
- **轻量接入 `@number-flow/react` 打造相机参数表盘与零抖动进度计数**（版本号暂维持 `v2.1.2` / `versionCode 11` 待全量完成后统一升级）
  - **改动**：封装 `src/components/RollingNumber.tsx`（`RollingNumber` + `RollingNumberGroup` + `parseShutterRolling` / `parseFocalRolling` / `splitSpeedForRolling`，生产环境采用等宽 `tabular-nums` + 420ms 临界缓动滚轮，测试环境直出等价文本零 Shadow DOM 冲突）；重构 `ImmersiveViewer.tsx` 底部 EXIF 参数卡为固定语义槽位（`focal` / `aperture` / `shutter` / `iso`）避免切图销毁重建，实现左右划切图时焦段、光圈、快门分母与 ISO 丝滑滚动；同步升级 `AppUpdateModal` 实时进度/MB/网速、`GalleryHeader` 馆藏与影集计数、`SpectrumWallView` 色系幅数及 `SettingsBackupModal` 存储三格统计；新增 `tests/number-flow-ui.test.tsx`。
  - **涉及文件**：`src/components/RollingNumber.tsx`、`src/components/ImmersiveViewer.tsx`、`src/components/AppUpdateModal.tsx`、`src/components/GalleryHeader.tsx`、`src/components/SpectrumWallView.tsx`、`src/components/SettingsBackupModal.tsx`、`src/styles/components.css`、`tests/number-flow-ui.test.tsx`。

### 2026-12-30（`v2.1.2` / `versionCode 11` Motion 物理弹簧液态胶囊与抽屉阻尼交互）
- **轻量接入 `motion` 打造 120Hz iOS 临界阻尼弹簧交互**
  - **改动**：新增 `src/motion/spring.tsx`（`LuminaMotionRoot` 封装 `LazyMotion(domMax)` + `MotionConfig(reducedMotion="user")`，提供 `SPRING_CAPSULE` / `SPRING_SHEET` / `SPRING_MODAL` 参数以及 `SpringModal` / `SpringSheet` 原语）；底栏 `FloatingDock`、顶栏「精选展厅 / 影集」分段栏与 3 视图切换器升级为 `layoutId` 共享液态玻璃滑块（深浅双主题高光边缘独立适配）；入馆菜单、排序菜单、EXIF 详情抽屉升级为支持顶部抓手下拉阻尼关闭的 `SpringSheet`（抓手 `touch-action: none` + `useDragControls` 避免与内部滚动冲突）；设置、影集管理、权限引导、删除确认、OTA 更新及入馆手记弹窗升级为 `SpringModal`；在测试环境跳过 `AnimatePresence` 退出滞留以保持全部同步单测稳定；新增 `tests/motion-spring-ui.test.tsx`。
  - **涉及文件**：`src/motion/spring.tsx`、`src/App.tsx`、`src/components/FloatingDock.tsx`、`src/components/GalleryHeader.tsx`、`src/components/PermissionGuideModal.tsx`、`src/components/PhotoExifDetailSheet.tsx`、`src/components/AlbumManagerModal.tsx`、`src/components/SettingsBackupModal.tsx`、`src/components/DeleteConfirmModal.tsx`、`src/components/AppUpdateModal.tsx`、`src/components/ImportRitualOverlay.tsx`、`src/styles/components.css`、`tests/motion-spring-ui.test.tsx`。

### 2026-12-28（大图环境背景双槽位乒乓零跳变修复）
- **修复深浅双主题大图左右切图时背景“跳动两下”Bug**
  - **改动**：重构 `AmbientBackdrop.tsx` 为固定双槽位（`Slot 0 / Slot 1`）Direct-DOM 乒乓轮换，移除结束搬运与卸载逻辑、升级为双层 `rAF` 防止首帧合并、`local` 模式槽位携带不透明 `var(--bg-obsidian)` 底色消除半透明叠加跌落，快速连续切图时取消旧调度并原地重定向顶层淡入槽位保住底层不透明槽位；`DarkroomSlideshow` 补充 `local` 属性；新增回归单测覆盖双槽位持久挂载、零搬运与连续快切。
  - **涉及文件**：`src/components/AmbientBackdrop.tsx`、`src/styles/components.css`、`src/components/DarkroomSlideshow.tsx`、`tests/v2-system-ux.test.tsx`。

### 2026-12-26（`v2.0.3` / `versionCode 8` 持续精修）
- **`a21da11` 应用内更新提速、并发测速优选与防卡 2% 改造**
  - **改动**：清理失效代理节点，升级为实测高速节点池（`gh-proxy.org` / `edgeone.gh-proxy.com` / `hk.gh-proxy.com` / `gh-proxy.com` / `cdn.gh-proxy.com` + 官方直连）；原生层新增并发首包测速选优（`Range` + `50 4B 03 04` 魔数校验）、`expectedSize` 总量兜底、250ms 定时推送进度与网速、5 秒 `< 80 KB/s` 低速自动换源、`cancelUpdateDownload` 中途取消；弹窗实时显示已下 MB / 网速并支持取消或改用浏览器下载。
  - **涉及文件**：`src/state/update-sources.ts`、`android/.../LuminaMediaPlugin.java`、`src/native/lumina-media.ts`、`src/components/AppUpdateModal.tsx`、`src/App.tsx`、`tests/batch1-fixes.test.tsx`。
- **`381bbab` 纯 GPU 双底层深浅主题呼吸切换 & 152+ 馆藏零重渲染**
  - **改动**：移除全部会触发 CPU/毛玻璃重绘及脏灰中间态的壳层 CSS 过渡与顶层遮罩；在 `.ambient-root` 最底层放置 `.ambient-theme-dark` + `.ambient-theme-light` 双合成层（280ms 纯 GPU `opacity` 过渡）；`use-library-store.ts` 的 `updateSettings` 仅替换 `settings` 保持 `photos`/`albums` 原引用；`App.tsx` 稳定化 7 个列表回调使 `React.memo` 生效；`StatusBar` 同步延至下一 `rAF`；网格父容器补充 `contain: layout style`。
  - **涉及文件**：`src/components/AmbientBackdrop.tsx`、`src/state/theme-manager.ts`、`src/state/use-library-store.ts`、`src/App.tsx`、`src/styles/liquid-glass.css`、`src/styles/components.css`、`tests/v2-system-ux.test.tsx`。
- **`6f264b8` / `a6b7610` 光影色谱回归 v2.0.2 单主色归类 & 保留原切页手感**
  - **改动**：移除多色系重复归类逻辑，恢复每幅作品归属唯一主色系（保留切页/切色系自动置顶）；回退尝试性的底栏左右切卡残影，保持原生简洁切页。
  - **涉及文件**：`src/media/palette-extractor.ts`、`src/components/SpectrumWallView.tsx`、`src/App.tsx`、`src/components/BlindBoxModal.tsx`、`src/components/SettingsBackupModal.tsx`。
- **`4c32084` 全相册选图器原生级秒开（去「加载更多」按钮）**
  - **改动**：`LuminaMediaPlugin.java` 新增 4 线程 `thumbPool` 与 `loadDeviceThumbnails`，180×180 JPEG 原子写入 `cacheDir/picker_thumbs/` 缓存（上限 1500 张）并以 `file://` 零 Base64 直出；`listDevicePhotos` 支持 300 条/批纯元数据极速返回；前端删除「加载更多」按钮，改用 `IntersectionObserver`（650px 预加载）+ 触底 1400px 自动静默分页。
  - **涉及文件**：`android/.../LuminaMediaPlugin.java`、`src/native/lumina-media.ts`、`src/components/DeviceAlbumPickerModal.tsx`、`src/styles/components.css`、`tests/batch1-fixes.test.tsx`。
- **`c1d5206` / `f54d878` 多源降级更新框架、列表流畅度与 `v2.0.3` 升级**
  - **改动**：抽离 `update-sources.ts` 多源降级配置、APK `> 1MB` + 魔数校验与 3 项超时兜底操作；长列表卡片启用 `content-visibility: auto` + `contain: layout style paint`，3D 堆叠拖动改纯 Direct-DOM ref；版本号升至 `v2.0.3`（`versionCode 8`）。

### 2026-12-25（`v2.0.1` → `v2.0.2` 深度重构与真机精修）
- **`73bb05e` / `fae6430` 极简精修与 `v2.0.2` 发版（`versionCode 7`）**
  - **改动**：删除图片放大缩小手势（单击瞬间显隐顶底栏）；彻底移除足迹地图模块与 `leaflet` 依赖（保留老馆藏 WGS-84 兼容）；自动清洗轻量入馆截图/下载图的底部文件名；精简设置页；全相册选图器新增点击缩略图全屏预看高清大图；更新弹窗结构化排版 Markdown 更新说明。
  - **涉及文件**：`src/components/ImmersiveViewer.tsx`、`src/state/viewer-gesture-machine.ts`、`src/storage/library-repo.ts`、`src/components/SettingsBackupModal.tsx`、`src/components/DeviceAlbumPickerModal.tsx`、`src/components/AppUpdateModal.tsx`、`src/components/GalleryHeader.tsx`。
- **`e10e846` ~ `c3e08b1` 大图 FLIP、实况布局、放映厅与相册无限分页精修**
  - **改动**：单轨零跳动 GPU FLIP + 统一 14px 圆角防回缩；`useScrollLock` 仅锁 `html` 保住吸顶栏；实况/声音按键内嵌底部 EXIF 参数卡右侧，EXIF 锁定为焦段/光圈/快门/ISO 统一卡片高度；放映厅居中自适应与按键防遮挡；相册分页支持全量读取突破 90 张上限。
- **`224df0b` / `d60f3cc` / `01734b2` 轻量化存储、光影色谱、底栏重组与 `v2.0.1` 发版（`versionCode 6`）**
  - **改动**：新导入与相机直拍切至 `uri_ref` 轻量相册引用模式（100% 兼容 116 幅老 `local_copy` 馆藏）并支持原图缺失重关联与私密锁存；安全移除「水印工坊」与「本地 ZIP 备份/换机迁移」（删除 `fflate`）；底栏重组为对称 5 项并合并「+ 入馆 / 相机」；新增「光影色谱」彩虹墙与 3D 背面 5 色卡；屏蔽实况 `<video>` 默认控件；关闭 Android Force Dark、根部包裹 `ErrorBoundary`、切后台暂停实况与放映厅。

### 2026-12-22（`v2.0.0` 基线成型）
- **`8df284c` / `5e88067` `v2.0.0` 核心交互与双主题基线**
  - **改动**：确立暗夜黑曜 / 晨雾冰晶液态玻璃双主题、120Hz Direct-DOM 查看器与 3D 正反面把玩、7 种排序、浏览自动隐藏顶底栏、4 风格暗房放映厅、5 卡扇形拾光抽卡、震动自定义与 ColorOS 边缘手势保护。
