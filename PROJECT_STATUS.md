# 流光影集 (Lumina Folio) 当前状态看板

- **当前版本**：`v2.2.2`（`versionCode 14`）｜**仓库地址**：https://github.com/2580369gool-svg/lumina-folio （公开仓库，推送 `main` 自动签名打包）
- **测试校验**：Vitest `21` 文件 / `80` 项测试通过，`npm run build` & `node scripts/generate-icons.mjs` & `npx cap sync android` 零报错
- **更新日期**：2027-01-02

---

## 1. 当前最新架构与导航布局
- **顶栏导航（2 项）**：`精选展厅` ｜ `影集`（吸顶 + 滚动自动显隐 + 右上角深浅主题与放映入口）
- **底部主导航（对称 5 项）**：`展厅` ｜ `取景印相` ｜ `+ 入馆` ｜ `光影色谱` ｜ `设置`
  - 点击 `+ 入馆` 弹出液态玻璃二选一菜单：「从相册导入」 / 「调用相机拍摄」
- **核心能力（已完成并真机验证）**：
  - **双主题与 120Hz 渲染**：默认晨雾冰晶浅色模式（冷启动原生底色与状态栏图标同步浅色），仅保留首页右上角一键切换深浅模式；底层双层合成背景（`.ambient-theme-dark/light`）纯 GPU `opacity` 280ms 呼吸过渡，大图与放映厅环境光采用固定双槽位（Slot 0/1）实色不透明乒乓轮换（350ms 纯 GPU 淡入，永不搬运不卸载，双主题零二次跳变），展厅上下边缘改为紧凑通透的液态玻璃渐进模糊；`styles.xml` 已禁用 Force Dark。
  - **5 张实拍体验样片 & 通用 Android 适配**：空展厅内置 5 张精选实拍 JPEG 样片（`public/samples/sample-01..05.jpg`）一键体验；移除 OPPO 专属文案与包名限定，面向通用 Android 手机（`流光影集_Android_*.apk`）。
  - **Motion 物理弹簧动效体系 & NumberFlow 数字滚轮**：轻量接入 `motion`（`LazyMotion + domMax` + `MotionConfig reducedMotion="user"`）驱动底栏/顶栏/视图切换 `layoutId` 液态玻璃滑块与全站 `SpringSheet`（抓手下拉阻尼关闭）/`SpringModal`；接入 `@number-flow/react`（`RollingNumber` + `RollingNumberGroup`），看图器 EXIF 参数卡（焦段/光圈/快门分母/ISO 固定语义槽位）、OTA 进度/MB/网速、展厅与光影色谱计数及设置存储统计全面升级为等宽滚轮切换。
  - **双存储馆藏与零 Base64 直出**：新入馆与相机直拍走轻量 `uri_ref` 引用模式（仅存缩略图 + 系统 `content://` URI，支持原图缺失降级重关联与单张私密锁存）；全相册选图器采用原生 4 线程磁盘缓存缩略图 + 300 条/批触底静默分页 + 点击预览大图。
  - **沉浸式查看与 3D 把玩**：单轨零跳动 GPU FLIP 进出（双向椭圆圆角反向补偿，返回展厅 0px 圆角跳动）、1:1 左右切图、3D 正反面把玩与手记排版、实况长按播放（已屏蔽 WebView 默认视频控件，实况/声音按键内嵌底部参数卡）、EXIF 精简卡片（扩大详情热区 + 零模糊重绘详情抽屉 + 幽灵点击防护）。
  - **光影色谱（v2.0.2 单主色模式）**：48×48 离屏 Canvas 后台分批提色（`requestIdleCallback` + `localStorage` 缓存），单主色连续彩虹墙，切页/切色系自动置顶。
  - **暗房放映厅 & 取景印相**：4 种居中自适应放映转场（切后台自动暂停）；「取景印相」支持 6 台透明 WebP 机背模板、EXIF 自动匹配与随机切换、横图上下 / 竖图左右（顺时针 +90° 竖握）自动构图、4 层 Canvas 2D 实时合成（相机投影严格置于 LCD 底层，预览与导出亮度 100% 一致）、拖拽/捏合零 React 重渲染 120Hz 预览与原图按需流式导出至系统相册 `Pictures/LuminaFolio`（导出成功仅保留右上角翠绿对勾弹簧回弹 + 轻震动反馈）。
  - **全新流光钛金 App 图标与暗房启动页（v2.2.0）**：由 `assets/icon-master.jpeg` 经 `scripts/render-icons-from-master.py` 渲染全套拉丝香槟钛金自适应图标（含 ColorOS 超椭圆出血层）、Android 12+ 冷启动 Logo 与 Web Favicon；`scripts/generate-icons.mjs` 升级为 CI 资产完整性校验门禁。
  - **独立全屏设置页 & dnd-kit 策展拖拽排序**：设置页取消居中遮罩弹窗，升级为与「展厅」「光影色谱」同级的原生全屏可滚动页面（底栏常驻简洁切页，系统返回键回到展厅）；接入 `@dnd-kit`（`MouseSensor + TouchSensor` + `createPortal` 浮层）支持专题影集列表抓手拖拽排顺序，以及进入专题后一键开启「策展编排」长按拖拽编排作品展陈顺序（`Album.photoOrder` 向后兼容持久化）。
  - **应用内 OTA 更新**：`update-sources.ts` 实测国内高速源池 + 原生并发首包测速选优（校验 `50 4B 03 04` APK 魔数）+ `expectedSize` 进度兜底 + 5 秒 `< 80 KB/s` 低速自动换源 + 实时 MB/网速与取消/浏览器下载兜底。

---

## 2. 明确已移除模块（禁止无故加回）
- **设置页「外观」切换项**（已移除，仅保留首页右上角深浅模式切换入口）
- **拾光抽卡**（已删除 `BlindBoxModal.tsx` 及关联样式，原入口替换为「取景印相」）
- **单图装裱（4 种相框）**（已安全移除 UI 与样式，统一简洁无边框呈现，保留历史 `framingMode` 数据字段只读兼容）
- **水印工坊**（保留 `library.json` 历史字段兼容，无 UI 入口）
- **本地无损 ZIP 备份 / OPPO 换机迁移**（已删除 `backup-archive.ts`、`device-export.ts` 与 `fflate` 依赖）
- **足迹地图**（已删除 `FootprintMapView.tsx` 与 `leaflet` 依赖；详情页仅保留只读 WGS-84 经纬度）
- **大图双指缩放 / 双击缩放 / 滚轮缩放**（点击画面瞬间显隐顶底栏，无双击等待延迟）
- **首页「器材快筛」**、瀑布流右下角焦段/编号角标、叠化切卡上下幅按钮与冗余提示、相册「加载更多」按钮
- **已废弃的实验动效**：`startViewTransition`+`clip-path` 主题切换、圆形扩散波纹、全屏顶层呼吸遮罩、带毛玻璃壳层 CSS 颜色过渡、底栏左右切卡叠化残影、底栏三页保活交叉叠化切换（`TabPageTransition`）、光影色谱多色重复归类

---

## 3. 老馆藏保护与数据结构底线
- 真机存有 **116 幅历史本地副本馆藏（~754 MB）**，旧数据缺少 `storageMode` 字段时一律默认按 `'local_copy'` 只读兼容。
- 严禁执行 `adb uninstall` 或清数据命令，真机安装**只允许 `adb install -r` 覆盖安装**，且绝不更换固定 Release Keystore 签名。
- 列表长滚动已启用 `content-visibility: auto`、`contain: layout style paint` 及 `React.memo` + 稳定回调隔离（修改主题等设置不再触发 152+ 张照片重渲染）。

---

## 4. 接下来待办清单
- [ ] 借助本次 `v2.1.0`（`versionCode 9`）发版，实测一次端到端国内手机网络 OTA 自动更新（验证并发测速选优、实时网速显示、低速换源与覆盖安装闭环）。
- [ ] 视后续体验按需升级 GitHub Actions 中的 Node 20 警告 Action（`checkout` / `setup-node` / `upload-artifact` / `action-gh-release`）。
- [ ] 收集用户新一轮真机使用反馈后再按最小改动原则迭代。
