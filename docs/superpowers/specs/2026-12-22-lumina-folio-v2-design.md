# 「流光影集」(Lumina Folio) v2.0 全量升级设计规格书

- **日期**：2026-12-22
- **目标专机**：OPPO Find X9 Pro (`PLG110` · ColorOS 17 / Android 17 · `1080×2354 @ 3.0x = 360×785dp` / `120Hz` ProXDR)
- **包名与升级约束**：`com.luminafolio.gallery`（沿用现有持久化 RSA-2048 签名密钥，`versionCode 5` / `versionName "2.0.0"`，确保 `adb install -r` 原地无损升级，100% 保留用户手机内已归档的全部原图、影集与手记）

---

## 一、升级意图与目标（Intent, Goals & Non-Goals）

### 1.1 核心意图
在 v1.1.2 已跑通离线无损原图归档与液态玻璃基础展厅之上，将「流光影集」从“能看的静态作品集”全面打磨为**媲美 ColorOS / iOS 原生旗舰相册触控水准的私人全能摄影馆藏 App**：彻底消除手势不跟手与穿透瑕疵，补齐摄影师日常最核心的**实况照片（Live Photo）、直拍入馆、全相册无损权限直通、街道级足迹地图、深浅双主题液态玻璃、详细 EXIF 档案、多维排序与原生级共享元素/视差跟手动画**。

### 1.2 核心目标（Goals）
1. **根治 4 项实机体验 Bug**：
   - 双指焦点缩放与拖拽 120Hz 零延迟跟手，松手停稳后再无感叠化千万像素原图；
   - 3D 相纸正反面全区域（含背面中部手记区）均可顺畅左右推拉翻转，支持轻拂速度吸附；
   - 任何弹窗/抽屉/看图页打开时，底层主界面滚动彻底锁死；
   - 全局屏蔽非输入框 UI 文本长按弹出的系统“复制/剪切”菜单。
2. **落地 11 项新增特性**：
   - 删除作品独立二次确认液态玻璃弹窗；
   - 照片完整 EXIF 与文件诊断参数展开抽屉；
   - 四档震动模式自定义开关（关闭 / 轻柔 / 标准 / 强劲）；
   - 7 种馆藏排序方式（入馆新旧、拍摄新旧、星级优先、体积大小、焦段顺序）；
   - 点击照片从缩略图位置全屏扩充打开、返回缩回原位的 FLIP 共享元素过渡动画；
   - 深色（暗夜黑曜）/ 浅色（晨雾冰晶）/ 跟随系统 三态液态玻璃主题；
   - OPPO / Android 实况照片（Motion Photo 内嵌微视频流 + 配对视频）无损导入、标识与长按/点按动态有声播放；
   - 主界面浏览上下边缘柔和渐变模糊遮罩；
   - `3D 堆叠画册流` 被叠化背景照片景深模糊与压暗，强力突出当前主照片；
   - 暗房放映厅 4 种切换特效（呼吸推镜、柔和叠化、胶片横移、3D 翻页）；
   - 读取照片 GPS 位置信息并渲染**方案 A（街道级真实在线瓦片地图 + 断网自动回退离线矢量底图）**足迹地图，同时支持无 GPS 相机作品（如富士 `X-T30 II`）手动标记拍摄足迹点；
   - 调用 OPPO 系统相机全像素直拍并自动走入馆礼花仪式。
3. **完成 5 项体验与流畅度进化**：
   - 主界面上下滑动时顶部栏与底部导航栏按 Twitter/X 手感自动隐藏与唤出；
   - 看图页左右切换升级为原生相册级 1:1 跟手三联视差滑动轨道（手指拖到哪，相邻照片跟到哪）；
   - App 内置「权限与全相册管理中心」（支持申请 `READ_MEDIA_IMAGES` + `READ_MEDIA_VIDEO` 访问相册所有照片、`ACCESS_MEDIA_LOCATION` 读取未抹除的原始 GPS 坐标、`CAMERA` 相机权限，并提供原生全相册直选器绕开系统受限选图器的 GPS 抹除）；
   - 「拾光抽卡」升级为 5 卡扇形洗牌选抽舞台 + 拍摄距今天数与背面故事联动；
   - 全局 120Hz 渲染管线优化（手势零 React 重渲染、离屏卡片 `content-visibility`、GPU 安全瓦片预算）。

### 1.3 非目标与反目标（Non-Goals & Anti-Goals）
- **绝不上传用户照片字节**：街道级足迹地图仅向公共瓦片服务请求地图背景瓦片，任何照片、缩略图、手记与精确人物信息绝不离开手机本地。
- **绝不破坏已归档原图 1:1 字节**：实况图提取微视频流时仅做只读切片另存副本（`live/<id>.mp4`），`originals/<id>.<ext>` 保持与源相册分毫不差。
- **绝不重新引入全屏大半径动态模糊球**：上下边缘渐变模糊与叠化背景模糊均严格限制图层面积与模糊半径，确保零 `tile memory limits exceeded`。

---

## 二、技术架构方案比选（Approaches）

我们评估了三种实现架构，用户已选定地图采用**方案 A**，工程底层采用与之配套的**架构一**：

1. **架构一（选定方案）：自研轻量原生 `LuminaMediaPlugin` Java 桥接 + 原生 DOM 矩阵手势引擎 + Leaflet 在线/离线双模足迹地图**
   - **做法**：在 `android/app/src/main/java/com/luminafolio/gallery/` 内直接编写零第三方商业 SDK 依赖的 Capacitor 原生插件 `LuminaMediaPlugin.java`（约 320 行），负责 Android 17 全相册权限检测/申请、`MediaStore` 全相册分页查询、`MediaStore.setRequireOriginal(uri)` 原始流直拷（保留 100% GPS 与 OPPO 实况微视频尾部流）、`FileProvider` 全像素相机直拍及系统状态栏深浅色图标切换；前端手势（双指焦点缩放、1:1 相册三联滑轨、3D 翻转、FLIP 扩充动画、Twitter 滚动隐栏）全部通过 `ref` + `requestAnimationFrame` 直接驱动 CSS `transform` 矩阵；地图采用内置打包的 `Leaflet` 加载国内直连高分街道瓦片（深/浅色自动匹配），瓦片不可达或离线时自动切换内置 SVG/Canvas 经纬中国与世界轮廓底图。
   - **权衡与优势**：既解决了纯 WebView `<input type="file">` 被 Android 17 系统选图器强制抹除 GPS 经纬度、无法区分“全部照片 vs 部分照片”权限的硬伤，又无需申请高德/Mapbox 商业密钥，APK 增量仅 ~60KB，完美支持无损覆盖升级。
2. **架构二（弃用）：纯 WebView HTML `<input>` API + React State 驱动手势**
   - **弃用原因**：Android 17 的 WebView `<input type="file">` 强制走沙盒 Photo Picker，系统层面会抹去照片 EXIF 中的 GPS 经纬度，导致“读取照片位置显示足迹”对新导入照片失效；且 `<input capture>` 无法稳定调控全像素输出与权限状态面板；React State 每帧重渲染无法跑满 120Hz 缩放。
3. **架构三（弃用）：接入重型原生地图 SDK（高德 Android SDK / Mapbox Native）与原生 Gallery Activity**
   - **弃用原因**：需要开发者实名 Key 与 SHA1 绑定，易出现签名鉴权白屏，且原生 Activity 割裂了统一的 iOS 26 液态玻璃视觉体系。

---

## 三、核心模块详细设计

### 3.1 4 项实机 Bug 修复规格

#### (1) 120Hz 双指焦点缩放与松手高清原图叠化（`ImmersiveViewer` / `ZoomRaw`）
- **手势矩阵直驱**：用 `transformRef = useRef({ scale: 1, x: 0, y: 0, gesturing: false })` 直接写 `zoomContainerEl.style.transform = translate3d(x, y, 0) scale(s)`；双指或单指触摸期间强制 `style.transition = 'none'`，彻底消除此前 `0.25s` 过渡动画在缩放每一帧产生的“橡皮筋滞后感”，且触摸移动全程 **0 次 React `setState`**。
- **双指中心焦点算法**：记录上一帧双指中心点 `(midX, midY)` 与距离 `dist`；当缩放倍率从 `s0` 变为 `s1` 时，按屏幕中心偏移实时修正位移：
  `nextX = midOffsetX - ((midOffsetX - prevX) * (s1 / s0)) + deltaMidX`（Y 轴同理），并按图片实际渲染宽高计算四周弹性边界，防止把图片拖出屏幕丢失。
- **分层无卡顿高清解码**：双指张开过程中始终渲染已在显存中的 `2160px` 预览图（零解码掉帧）；仅在双指停止移动 `180ms`（或双击放大 `2.5x` 动画结束）后，在顶层挂载异步 `img.decode()` 完成的 `100%` 原图图层并透明度渐显，缩放复位 `1x` 时卸载原图纹理释放内存。

#### (2) 3D 相纸全区域顺畅拖拽翻转（`PhotoCard3D` + `ImmersiveViewer`）
- **根因消除**：
  1. 在 `Flip3D` 模式（或当前正处于背面 `isShowingBackFace === true`）下，给 `.viewer-center-stage` 与 `.photo-slab-3d, .photo-slab-3d *`（除底部「编辑手记」按钮外）统一设置 `touch-action: none`；将 `.back-body` 的 `overflow-y` 在非超长文本或拖拽态下锁定为 `hidden`，彻底杜绝背面中部区域吞掉横向 `pointermove`。
  2. 只要照片当前已翻到背面，即使用户未点 `3D 把玩` 胶囊，在背面任意位置左右滑动也直接触发 3D 翻回正面（符合直觉）。
  3. 3D 拖拽过程同样采用 DOM `ref` 直写 `.photo-slab-3d` 的 `transform: rotateY(...) rotateX(...)`（`transition: none`），松手时若旋转角跨过 **`±55°`**（约 `70px` 位移）或横向挥动速度 **`|vx| > 0.42 px/ms`**，即刻以弹簧曲线吸附至下一面（`180°` 整数倍）并触发震动反馈。

#### (3) 全局模态遮罩底层滚动锁（`useScrollLock`）
- 新增模块级引用计数 Hook `useScrollLock(active: boolean)`：当任一浮层（设置备份、水印工坊、影集管理、入馆感受、删除确认、详细 EXIF 抽屉、全相册选图器、拾光抽卡、沉浸看图、放映厅、足迹地图弹窗）处于打开状态时，计数器 `> 0`，将 `document.documentElement.style.overflow = 'hidden'` 且在遮罩空白处拦截 `touchmove` 外溢；所有浮层关闭归零后恢复滚动，主界面再也不会隔着弹窗被误滑。

#### (4) 屏蔽长按 UI 文字的复制/剪切系统菜单
- 在 `liquid-glass.css` 全局设置：
  `* { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }`
  仅对 `input, textarea, [contenteditable="true"], .selectable-text` 开放 `user-select: text; -webkit-user-select: text;`；
- 在 `main.tsx` 注册全局 `contextmenu` 与 `selectstart` 守卫：目标不是 `INPUT` / `TEXTAREA` 时直接 `e.preventDefault()`，彻底杜绝 ColorOS WebView 弹出系统“复制/剪切/分享”悬浮条。

---

### 3.2 原生桥接插件 `LuminaMediaPlugin.java`（权限中心 · 全相册无损直通 · 相机直拍 · 系统栏主题）

在 `android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java` 实现并由 `MainActivity.onCreate` 调用 `registerPlugin(LuminaMediaPlugin.class)` 注册：

1. **AndroidManifest 权限升级**：
   - 新增 `<uses-permission android:name="android.permission.CAMERA" />`
   - 新增 `<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />`（配合配对实况视频读取）
   - 新增 `<uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />`（用于精准识别 Android 14~17 用户是给了“全部照片访问”还是“仅选定照片”）
   - 声明 `<uses-feature android:name="android.hardware.camera" android:required="false" />`
2. **插件核心方法**：
   - `getPermissionsStatus()`：返回 `{ photos: 'all' | 'limited' | 'denied', mediaLocation: boolean, camera: boolean }`。判断逻辑：在 Android 14+ 上，若 `READ_MEDIA_IMAGES == GRANTED` 则为 `'all'`（可访问相册所有照片）；若未获全部授权但 `READ_MEDIA_VISUAL_USER_SELECTED == GRANTED` 则为 `'limited'`；否则 `'denied'`。
   - `requestAppPermissions({ scope: 'all' | 'photos' | 'camera' })`：发起运行时权限弹窗申请 `READ_MEDIA_IMAGES`、`READ_MEDIA_VIDEO`、`ACCESS_MEDIA_LOCATION`、`CAMERA`。
   - `openSystemPermissionSettings()`：跳转 `Settings.ACTION_APPLICATION_DETAILS_SETTINGS`（包名直达 ColorOS 17 该应用的权限设置页，方便用户把“部分允许”切换为“始终全部允许”）。
   - `listDevicePhotos({ limit, offset, albumBucket })`：当拥有相册权限时，直接查询 `MediaStore.Images.Media.EXTERNAL_CONTENT_URI` 返回手机相册列表（`contentUri`、文件名、拍摄时间、宽高、体积、相册文件夹名 `BUCKET_DISPLAY_NAME`）及 `ThumbnailUtils` / `loadThumbnail` 极速缩略图 Base64/URI，驱动 App 内置的**「全相册无损选片抽屉」**。
   - `copyUriToPrivateOriginal({ contentUri, destRelPath })`：在 Java 后台线程通过 `MediaStore.setRequireOriginal(uri)` 打开原始未脱敏字节流，直接流式拷贝进 `getFilesDir()/<destRelPath>`（零 Base64 内存翻倍，**100% 保留照片内嵌的 GPS 经纬度与 OPPO 实况照片尾部 MP4 视频流**！），并同时扫描尾部的 Motion Photo MP4 偏移直接切出 `live/<id>.mp4`（若检测到内嵌微视频）。
   - `captureWithCamera({ destRelPath })`：先校验/请求 `CAMERA` 权限，在 `getFilesDir()/<destRelPath>` 创建目标原图文件，通过 `FileProvider.getUriForFile` 生成写入 URI 并启动 `MediaStore.ACTION_IMAGE_CAPTURE` 调起 OPPO 原生相机，拍完返回原图相对路径、字节大小与文件名，前端直接走无损入馆 + 礼花 + 感受手记仪式！
   - `setSystemBarsAppearance({ theme: 'dark' | 'light' })`：动态切换 ColorOS 状态栏与底部导航条图标深浅色（浅色主题下状态栏时间/电量自动变为深墨色，清晰可读）。

---

### 3.3 实况照片（OPPO / Android Motion Photo & 配对 Live Photo）架构

1. **双通道实况识别引擎（`src/media/motion-photo.ts`）**：
   - **通道 A：OPPO / Google / 小米 / 三星 单文件 Motion Photo 内嵌流解析**
     扫描原图头部 64KB~256KB XMP 元数据块（无需重编码原图）：
     - 匹配 `GCamera:MicroVideoOffset="(\d+)"` 或 `MicroVideoOffset>(\d+)<`，或 Camera V2 Container Directory 中 `Item:Semantic="MotionPhoto"` 的 `Item:Length="(\d+)"`；
     - 从文件末尾倒推 `videoOffset = totalBytes - length`，校验 `[videoOffset + 4 .. videoOffset + 8]` 是否包含 ISO BMFF `ftyp` 签名（如 `ftypmp42`、`ftypisom`、`ftyphevc`）；若 XMP 缺失偏移值但标记了 MotionPhoto，则在尾部 16MB 范围内安全检索最后一个合法 `ftyp` MP4 头；
     - 验证通过后，将 `bytes.subarray(videoOffset)` 写入 `live/<photoId>.mp4`（原生导入路径下也可由 Java 直接流式切出），`originals/<photoId>.jpg` 仍保留包含微视频在内的 100% 原始文件！
   - **通道 B：多文件配对导入（`IMG_001.JPG/HEIC` + `IMG_001.MP4/MOV`）**
     当用户在一次多选中同时选入同名主图与 `.mp4` / `.mov` 短视频（`<= 25MB`）时，自动配对合并为一幅实况作品，视频存入 `live/<photoId>.mp4`。
2. **展示与交互**：
   - 数据结构：`PhotoItem` 新增可选字段 `isLivePhoto?: boolean`、`liveVideoPath?: string`、`liveMimeType?: string`（向后 100% 兼容老数据，且 `backup-archive.ts` 无损备份恢复同步打包 `live/*`）。
   - 展厅卡片左上角展示精致同心圆 **`◉ 实况`** 微标；
   - 看图页（`ImmersiveViewer`）：顶部/左上显示 **`◉ 实况`** 液态胶囊（带静音/有声小喇叭切换），**点击「实况」胶囊或在 `Browse1X` 正面长按画面 `260ms`** 即刻触发柔和微振、平滑叠化播放高帧率实况动态画面与现场环境音，松手或播完柔和落回高清静态照片！

---

### 3.4 11 项新增与 5 项体验优化交互规格

1. **深浅模式（`themeMode: 'dark' | 'light' | 'system'`）**：
   - **暗夜黑曜（Dark）**：延续深邃 `#06070b` 黑曜底色、香槟金高光与暗调折射液态玻璃；
   - **晨雾冰晶（Light）**：定制 iOS 26 浅色珠光液态玻璃变量体系（`--bg-obsidian: #f2f4f8` 暖白雾底、`--lg-bg` 高透磨砂白玻璃 `rgba(255,255,255,0.74)` + 纯白高光内描边 + 柔和冷灰投影、深墨蓝灰主文字 `#0f172a`、琥珀金重点色 `#b45309`），顶栏提供一键深浅快切按钮，设置页支持三态（暗夜 / 晨雾 / 跟随系统）。
2. **点击照片全屏扩充 / 缩回过渡动画（FLIP Hero Transition）**：
   - 每张展厅照片卡片挂载 `data-photo-card-id={photo.id}`；点击时记录该卡片 `getBoundingClientRect()` 为 `originRect`；
   - `ImmersiveViewer` 首帧通过 `useLayoutEffect` 计算目标相纸 `targetRect`，先置逆变换 `translate3d(dx, dy, 0) scale(sx, sy)` 与背景遮罩 `opacity: 0`，下一帧以 `320ms cubic-bezier(0.2, 0.9, 0.22, 1)` 丝滑扩充至全屏并浮现顶部/底部玻璃栏；
   - 点击返回（或侧滑返回）时，查找当前照片对应的展厅卡片 `DOMRect`，执行 `260ms` 缩回原卡片位置的收拢动画后再卸载看图器。
3. **看图页原生相册级 1:1 跟手左右滑图轨道（3-Slide Parallax Track）**：
   - 在 `Browse1X` 态下，展台内部渲染高性能力学滑轨，仅挂载 **`[上一张, 当前张, 下一张]`** 最多 3 个槽位（间距 `16px`）；
   - 手指横向拖动 `dx` 时，整个滑轨通过 DOM `ref` 实时跟随手指 `1:1` 平移（首尾边界自动切换 `0.32` 阻尼回弹），相邻照片同时带微视差滑入视野；
   - 松手时按位移（`> 22%` 屏宽）或挥动速度（`|vx| > 0.38 px/ms`）以 `280ms` 临界阻尼弹簧滑入目标槽位，动画落定后再无闪烁同步 `currentIndex`。
4. **主界面上下滑动 UI 自动隐藏 + 上下边缘柔和渐变模糊**：
   - **Twitter/X 式跟手隐栏**：监听窗口纵向滚动增量 `deltaY`——向下连续滚动 `> 26px`（且 `scrollY > 56px`）时，顶部悬浮快捷工具条与底部导航 Dock（及顶部静态区）平滑收起淡出，把整块 `6.78"` Find X9 Pro 屏幕完全让给作品；只要手指向上微滑 `> 12px` 或回到顶部，顶栏与底栏即刻灵动滑回！
   - **上下边缘渐变模糊层**：在屏幕顶端（`height: calc(var(--safe-top) + 24px)`）与底端（`height: calc(var(--safe-bottom) + 28px)`）放置固定窄条渐进羽化遮罩（`backdrop-filter: blur(8px)` + `mask-image: linear-gradient(...)`），照片滚入屏幕上下边缘时呈现柔和光学虚化过渡，且窄条面积不到全屏 8%，完全不占 GPU 图块显存。
5. **多种排序（7 种）**：
   - 在首页筛选栏头部提供「排序」液态胶囊下拉/弹层：
     1) `入馆时间：最新优先`（默认）
     2) `入馆时间：最早优先`
     3) `拍摄时间：最新拍摄`
     4) `拍摄时间：最早拍摄`
     5) `星级评分：高星与代表作优先`
     6) `原图体积：从大到小`
     7) `镜头焦段：广角到长焦`
6. **照片详细参数展开抽屉 & 删除二次确认弹窗**：
   - **详细参数展开**：点击看图页底部紧凑 EXIF 铭牌右侧的 **`详情 ⌄`** 按钮，展开液态玻璃详情面板，分四组展示：① 光学与曝光（品牌、机身、镜头、物理焦距、等效焦距、光圈、快门、ISO、曝光补偿、测光、白平衡、闪光灯）；② 图像与存储（分辨率、百万像素、色彩空间、精确文件大小、MIME 格式、是否实况照片、馆藏编号）；③ 时间轴（精确拍摄时间、无损入馆时间）；④ 地理足迹（GPS 经纬度坐标 +「在足迹地图查看」或「手动标注拍摄地点」按钮）。
   - **删除二次确认弹窗**：点击「移除」不再直接把小按钮改字，而是弹出居中高警示液态玻璃确认框（展示缩略图、馆藏号、文件大小及“系统相册原图不受影响”说明，需点红色「确认从馆藏移除」才执行删除）。
7. **震动模式自定义开关**：
   - 设置页新增「触觉震动反馈强度」四档分段胶囊：`关闭` / `轻柔` / `标准`（默认）/ `强劲`；`haptics.ts` 根据档位动态映射 Capacitor `ImpactStyle.Light / Medium / Heavy` 及 Web `navigator.vibrate` 脉冲时长，`关闭` 态下全局静默。
8. **`3D 堆叠画册流` 被叠化背景照片模糊突出主照片**：
   - 在 `deck3d` 视图中，非中心照片（`offset !== 0`）按层级施加 `filter: blur(${Math.min(7, Math.abs(offset) * 3.5)}px) brightness(${Math.max(0.45, 0.72 - Math.abs(offset) * 0.14)})`，中心当前主照片 `offset === 0` 保持 100% 锐利高亮并带悬浮投影，主次层次一眼分明；同时修复 `deck3d` 水平拖拽跟手预览。
9. **暗房放映厅 4 种展示效果**：
   - 放映厅顶部悬浮轻触唤出的极简玻璃控制条，支持实时切换：
     - `呼吸推镜`（Ken Burns 缓慢推进缩放）
     - `柔和叠化`（双层电影级慢速交叉溶解 Crossfade）
     - `胶片横移`（暗房胶片过片平滑推入）
     - `立体翻页`（3D 画册翻面切换）
     以及 `3秒 / 5秒 / 8秒` 节奏调节。
10. **足迹地图（方案 A：街道级在线地图 + 离线底图回退 + 手动标点）**：
    - 顶栏分段导航升级为 4 项：`精选展厅` · `专题影集` · `足迹地图` · `器材快筛`；
    - **在线街道级模式**：内置 `leaflet` 引擎，深色主题自动加载高对比暗夜街道瓦片 / 国内直连高德矢量街道瓦片（带瓦片源健康探测与一键切换“标准街景 / 暗夜极简”图层），相近坐标自动聚合为带数字角标的**圆形液态玻璃缩略图足迹锚点**，点击锚点在地图底部滑出该地点的照片胶片条，可一键点开大图；
    - **离线矢量回退模式**：当无网络或瓦片加载超时，无缝平滑切换至内置离线经纬网格与中国/世界陆地轮廓矢量画布，所有 GPS 照片锚点按真实经纬度投影正常缩放点选，绝不白屏；
    - **无 GPS 照片补标足迹**：针对富士 `X-T30 II` 等机身未写入 GPS 的照片，支持在足迹地图或照片详情抽屉点击「在地图上点选拍摄位置」为馆藏补标足迹坐标（仅保存在馆藏 JSON 元数据中，不篡改原图字节）。
11. **调用本地相机直拍 & 底部导航布局**：
    - 底部液态玻璃悬浮 Dock 中央升级为双联快门胶囊：**`[+ 入馆]`**（支持选择“全相册无损选图”或“系统相册选图”）与 **`[📷 拍摄]`**（直接拉起 OPPO 系统相机全像素拍摄入馆）。
12. **拾光抽卡（时光抽卡）升级**：
    - 进入拾光抽卡时呈现 **5 张背面朝上的暗房烫金馆藏卡扇形洗牌动效**；支持左右拨动扇面或点击任意一张抽出，卡片飞入舞台中央并可 3D 翻面查看照片、自动计算「拍摄于 X 天前 / 具体时分」的时光印记、展示背面手记，或一键重新洗牌再抽。

---

## 四、向后兼容与数据迁移（Data Compatibility）

- `LibrarySnapshot.version` 升级至 `2`，读取手机上现有的 `v1` `metadata/library.json` 时自动无损补齐新增默认设置（`themeMode: 'dark'`, `hapticLevel: 'medium'`, `defaultSortBy: 'importedDesc'`, `slideshowStyle: 'kenburns'`），现有的 6 幅馆藏原图、缩略图、影集与水印预设 **零丢失、零重导**。
- `backup-archive.ts` 流式 ZIP 导出与恢复升级为同时兼容 `live/<id>.mp4` 实况视频流，旧版 `v1` 备份包依然可 100% 正常恢复。

---

## 五、留给实现阶段的工程细节（Left to the Builder）

- 具体 CSS Token 数值微调、Leaflet 国内可达瓦片源的超时竞速优先级（高德公共瓦片 vs Carto 双源自动择优）、扇形洗牌动画的具体角度曲线及单元测试用例拆分由实现计划细化。
