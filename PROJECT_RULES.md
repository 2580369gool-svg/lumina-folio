# 流光影集 (Lumina Folio) 项目规则与开发交接规范

> 本文档为最高优先级工程约束。任何跨会话协作或功能迭代，动手改代码前必须先阅读并严格遵守以下红线。

## 【跨会话记忆纪律】
1. **新会话起步必读**：开启任何新对话或交接任务前，按顺序先阅读 `PROJECT_RULES.md` → `PROJECT_STATUS.md` → `DEV_LOG.md`，禁止凭记忆猜测已移除功能或重复踩已验证的坑。
2. **改动后强制同步文档**：每次修复 Bug 或完成功能改造并经用户确认后，**必须同步更新** `PROJECT_STATUS.md`（保持 100 行内精简基线）与 `DEV_LOG.md`（按日期倒序追加改动、涉及文件与避坑经验）。
3. **只改已确认范围**：文档同步同样严禁在公开仓库中写入任何本机绝对路径、设备序列号、密钥或 Token。

## 1. 项目基础信息与技术栈
- **应用名称**：流光影集（Lumina Folio）
- **包名**：`com.luminafolio.gallery`
- **目标设备**：OPPO Find X9 Pro（ColorOS 17 / Android 17，1080×2354 @ 3.0x = 360×785dp，120Hz）
- **核心技术栈**：Capacitor 7 + React 19 + TypeScript + Vite
- **测试框架**：Vitest + happy-dom + `@testing-library/react`
- **主要依赖**：`exifr`、`lucide-react`（`fflate` 与 `leaflet` 已移除，勿无故重新引入）
- **自研原生插件**：`android/app/src/main/java/com/luminafolio/gallery/LuminaMediaPlugin.java`
  - **硬性约束**：`MainActivity.java` 中 `registerPlugin(LuminaMediaPlugin.class)` 必须位于 `super.onCreate()` 之前。

## 2. 液态玻璃双主题与 UI 规范
- **双套主题**：
  - 暗夜黑曜（`dark`，`--bg-obsidian: #06070b`）
  - 晨雾冰晶（`light`，`--bg-obsidian: #eef1f7`）
  - 跟随系统（`system`），切换时在下一 `requestAnimationFrame` 异步同步 `StatusBar` 与 `luminaMediaBridge.setSystemBarsAppearance(resolved)`。
- **主题切换渲染红线**：
  - 严禁在切换主题时挂载全屏顶层遮罩或对带 `backdrop-filter` / `box-shadow` 的壳层做 CSS 颜色过渡；必须仅由最底层双层背景（`.ambient-theme-dark` / `.ambient-theme-light`）做纯 GPU `opacity` 呼吸过渡，照片 `<img>` / `<video>` 全程保持原亮度不动。
- **严禁原生浏览器/系统表单弹窗**：
  - 禁止使用原生 `<select>`（Android WebView 会弹出白底单选框破坏视觉）、`<input type="date/time">`、`window.alert()`、`window.confirm()`、`window.prompt()`。
  - 所有选择器、确认框、更新提示均须使用 App 内自定义液态玻璃 Bottom Sheet / Modal，兼容深浅双主题，并接入 `useScrollLock` 与 `useBackHandler`。
- **动效风格**：克制的临界阻尼弹簧（`--spring-smooth` / `--spring-tactile`），按压缩放至 `0.95–0.96`，禁止廉价花哨动效。

## 3. 核心防回归红线
1. **最小改动纪律**：
   - 先给方案，获确认后再改代码。
   - 严禁大面积重写整文件，严禁“顺手重构”与当前任务无关的模块。
2. **固定 Release 签名与数据结构**：
   - 云端 CI 固定使用仓库 Secrets（`LUMINA_KEYSTORE_BASE64` 等）签名，严禁更换 Keystore，否则覆盖安装会失败或清空用户馆藏。
   - 保持 `PhotoItem` 与 `library.json` 数据结构向后兼容。
   - 每次正式发版递增 `versionCode` 与 `versionName`。
3. **原图、双存储模式与隐私底线**：
   - 新导入照片采用轻量相册引用模式（`storageMode: 'uri_ref'`，仅存小缩略图 + 系统 `content://` URI），老馆藏（无 `storageMode` 或 `'local_copy'`）必须保持 100% 只读兼容，严禁破坏现有私有原图。
   - 严禁将大图或大量缩略图转成 Base64 跨桥传给 JS，统一通过原生流式落盘 + `Capacitor.convertFileSrc` 零拷贝读取。
   - 照片原图字节绝不上传任何远程服务器；实况照片仅做只读 MP4 切片提取。
   - 本仓库为公开仓库，严禁提交任何密钥、Token、个人本机绝对路径或真实设备序列号。
4. **滚动与 GPU 显存安全区**：
   - `html` 保持 `overflow-x: clip; overflow-y: auto`，`#root` 保持 `overflow: visible`，`useScrollLock` 仅锁 `html` 绝不锁 `body`。
   - 严格控制 `backdrop-filter` 面积与模糊半径，禁止多层超大 `filter: blur(...)` 或 SVG `<feTurbulence>`，杜绝 `tile memory limits exceeded`。
   - 3D 卡片正反面分离至独立 Z 平面（`±1px`），不在 3D 变换平面上叠加 `backdrop-filter` 或侧边厚度条；`.deck-stage` 严禁添加 `contain: paint`。
5. **边缘手势与历史坐标兼容**：
   - 屏幕左右各保留至少 `28–32px` ColorOS 侧滑返回保护区（`isInColorOsEdgeGuard`）。
   - 历史馆藏中的 GPS 字段始终保留 **WGS-84** 存储兼容（详情抽屉只读展示）。

## 4. 打包、验收与 USB 真机调试流程
- **云端打包**：推送至 `main` 后，GitHub Actions（`.github/workflows/build-apk.yml`）自动编译签名的 `arm64-v8a` Release APK 并发布至 Releases。
- **本地验证命令**：
  ```powershell
  npx vitest run
  npm run build
  npx cap sync android
  ```
- **USB 真机覆盖安装**（电脑未安装 Android Studio，仅使用 platform-tools）：
  ```powershell
  # 严禁使用 adb uninstall（会清空手机里已珍藏的照片馆藏！）
  & "<ADB_PATH>\adb.exe" -s "<DEVICE_SERIAL>" install -r "<APK_PATH>"
  ```
- **真机截图隐私守则**：通过 adb 截屏前必须先检查 `mCurrentFocus` 确认当前前台窗口为 `com.luminafolio.gallery`。
