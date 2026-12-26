# 流光影集 (Lumina Folio) 当前进度与待修清单

- **当前版本**：`v2.0.3`（`versionCode 8`）
- **仓库地址**：https://github.com/2580369gool-svg/lumina-folio （公开仓库）
- **基线提交**：`c1d5206` → `v2.0.3` 正式发版

---

## 1. v2.0.0 已完成能力（禁止无故回退）
- 液态玻璃双主题（暗夜黑曜 / 晨雾冰晶 / 跟随系统）+ ColorOS 状态栏适配
- 全相册无损原图直选（`LuminaMediaPlugin` + `setRequireOriginal`，保留 GPS 与实况视频流）+ 本地相机直拍
- 120Hz Direct-DOM 沉浸式大图查看器（三态手感：浏览切图 / 3D 把玩 / 高清焦点缩放）、实况长按播放、EXIF 详情抽屉、删除二次确认、自定义水印与 3D 背面手记排版
- 足迹地图（Leaflet + 高德街道瓦片，WGS-84 存储与 GCJ-02 渲染转换，支持无 GPS 作品手动标点）
- 暗房放映厅（4 种转场效果）、5 卡扇形拾光抽卡、7 种排序、浏览自动隐藏顶栏/底栏、边缘渐变模糊、自定义震动档位

---

## 2. 第一批任务清单（已完成，暂不递增版本号）
- [x] **第一步**：创建 `PROJECT_RULES.md` 与 `PROJECT_STATUS.md` 固化交接规则
- [x] **第二步**：全局排查并替换原生 `<select>` 白底单选框（`GalleryHeader.tsx` 排序胶囊、`SettingsBackupModal.tsx` 恢复模式）为自定义液态玻璃交互组件
- [x] **第三步**：修复 v2.0.0 暂缓的 5 个小问题（跳过 `backup-archive.ts`）：
  1. `GalleryViews.tsx`：3D 堆叠画册增加 `didDragRef` 防拖动误打开照片
  2. `DeviceAlbumPickerModal.tsx`：相册切换加请求序号防列表错乱
  3. `DarkroomSlideshow.tsx`：切换效果补双层叠化并重置计时
  4. `scroll-lock.ts`：`.selectable-text` 判定兼容 `Text` 节点
  5. `use-library-store.ts`：仅选 `.mp4` 无对应图片时给出明确提示
- [x] **第四步**：接入公开仓库应用内检查更新与自动覆盖安装（冷启动 + 设置页手动检查、液态玻璃更新弹窗、`LuminaMediaPlugin` 下载进度与 FileProvider 安装、启动/下载前自动清理 `cacheDir/updates` 残留旧包）

---

## 3. 第二批任务清单（UI、动画、3D 交互与精简，已完成，暂不递增版本号）
- [x] 单图共享元素 Hero 过渡（打开/关闭期间隐藏相邻轨道、背景与顶底栏错峰淡入淡出）
- [x] 快速切图防卡顿、顶栏/底栏乐观即时同步、`AmbientBackdrop` 双层平滑渐显
- [x] 首次点击「翻面」带 3D 过渡动画、3D 多圈旋转最短正面角度归位、3D 把玩恢复长按实况、3D 提示 2 秒自动淡出
- [x] 浅色模式 3D 断层修复 & 背面「编辑手记」高对比度、首页吸顶遮罩、副标题防截断、EXIF 防截断、焦段筛选不位移
- [x] 展厅缩略图首屏优先分批并发加载 + `decoding="async"`
- [x] 精简足迹地图底图选项、瀑布流右下角焦段/编号、首页「器材快筛」、叠化切卡上一幅/下一幅按钮与冗余文案

## 4. 第三批任务清单（实况控件屏蔽、底栏重组、动态权限与光影色谱，已完成，暂不递增版本号）
- [x] 屏蔽实况 `<video>` 默认播放器控件与覆盖播放按钮（`PhotoCard3D.tsx` + `components.css`）
- [x] 安全移除「水印工坊」组件/样式/引用（保留 `library.json` 历史字段兼容）；底栏重组为对称 5 项：`展厅 | 拾光抽卡 | + 入馆 | 光影色谱 | 设置`，点击「+ 入馆」弹出液态玻璃二选一菜单
- [x] 完善相册与相机首次使用动态权限申请，支持 `limited` 重新选图/全部允许与永久拒绝液态玻璃引导跳转系统权限页
- [x] 新增「光影色谱」彩虹墙视图与 `48×48` 离屏 Canvas 5 色卡提取器（`requestIdleCallback` 分批后台调度 + `localStorage` 增量缓存 + 删图同步清理 + 3D 背面 5 色卡复制与同色系联动）

## 5. 第四批任务清单（相册引用模式与移除 ZIP 备份，已完成，暂不递增版本号）
- [x] `PhotoItem` 新增 `storageMode` / `sourceUri` / `liveSourceUri` / `originalMissing` / `thumbByteSize`，老馆藏（无 `storageMode`）默认 `'local_copy'` 100% 兼容
- [x] 原生 `LuminaMediaPlugin.java` 新增 `inspectUriForReference`（仅存 ~50-120KB 缩略图与 EXIF/WGS-84/实况检测）、`resolveUriForViewer`（零 Base64 临时流式加载）、`extractLiveVideoToTempCache`（按需实况提取）、`cleanupTempViewerCache`（自动清理）及相机写入 `DCIM/LuminaFolio` 走 `uri_ref`
- [x] 大图原图失效兜底（保留缩略图 + 低干扰提示条 + 重新关联原图 / 移出馆藏 / 仅保留缩略图）与详情抽屉单张「私密锁存」
- [x] 设置页彻底移除“一键本地无损备份包 / OPPO 换机迁移”，删除 `backup-archive.ts` / `device-export.ts` 与 `fflate` 依赖，升级体积统计区分本地实占与已节省空间

## 6. 流畅度与稳定性 Top 5 优先项 & v2.0.1 发版（已完成）
- [x] 关闭 Android Force Dark（`styles.xml`），防 ColorOS 强制反色破坏「晨雾冰晶」与玻璃质感
- [x] Hero 开闭过渡改纯 GPU `transform/opacity` FLIP 矩阵，消除 120Hz 布局重排
- [x] 根部接入全局 `ErrorBoundary` 兜底（自动解锁滚动锁、提供恢复展厅按钮）
- [x] 监听 `visibilitychange`，锁屏/切后台自动暂停实况播放与暗房放映厅轮播计时
- [x] 相册引用导入按 `sourceUri` 去重 + 单张异常隔离；统一递增版本号至 `v2.0.1`（`versionCode 6`）与升级 CI `setup-java@v5`

## 7. v2.0.2 真机深度精修与极简升级（已完成）
- [x] 放映厅居中自适应与按键防遮挡；底部 EXIF 参数卡片锁定行高仅留焦段/光圈/快门/ISO，实况与声音按键内嵌参数栏右侧
- [x] 取消替身克隆层，改为单轨零跳动 GPU FLIP、统一 14px 圆角防回缩、光影色谱裁切图等比平滑过渡、吸顶栏防跳出（仅锁 `html`）、边缘渐变模糊平滑淡入淡出
- [x] 全相册直选支持 60 张/页无限触底分页，并支持点击缩略图全屏预看高清大图与左右切换/勾选
- [x] 删除图片放大缩小手势（轻点即刻显隐 UI）与足迹地图模块（移除 `leaflet` 减小包体，老馆藏 WGS-84 字段兼容保留）
- [x] 彻底清理轻量入馆截图与下载图底部自动文件名；设置页面精简整合；深浅主题切换改为从按键处圆形渐变扩散；更新弹窗结构化呈现「本次更新说明」
- [x] 版本号递增至 `v2.0.2`（`versionCode 7`）

## 8. v2.0.3 国内更新加速、全相册原生秒开与全屏同步深浅切换（已完成）
- [x] 升级 `update-sources.ts` 为实测高速国内节点池（`gh-proxy.org` / `edgeone.gh-proxy.com` / `hk.gh-proxy.com` / `gh-proxy.com` / `cdn.gh-proxy.com` + 官方直连），原生层新增并发首包测速选优（`Range` + `50 4B 03 04` 魔数校验）、`expectedSize` 进度兜底、5 秒 `< 80 KB/s` 低速自动换源、250ms 实时 MB/网速回传以及中途取消/改用浏览器下载控制
- [x] 深浅主题切换重构为纯 GPU 120Hz 底层双层背景 `opacity` 呼吸过渡（`.ambient-theme-dark` + `.ambient-theme-light` 280ms 独立合成层；文字/边框/毛玻璃底色瞬切消除脏灰与 CPU 重绘；`use-library-store` `updateSettings` 保留原数组引用 + `App.tsx` 稳定回调使 152+ 张馆藏列表 0 次 React 重渲染；StatusBar 延至下一 `rAF` 异步同步；右上角日月图标保留 280ms 轻柔旋转缩放呼吸动效）
- [x] 光影色谱保持 v2.0.2 单主色归类编排，且切页与切换色系自动滚动至顶部首行
- [x] 全相册选图器去除「加载更多」按钮，改用原生 4 线程磁盘缓存缩略图 + 零 Base64 直出 + 触底无缝静默分页
- [x] 全局流畅度优化：长列表卡片启用 `content-visibility: auto` + `contain: layout style paint`，`GalleryViews`/`SpectrumWallView`/`AmbientBackdrop` 记忆化隔离，3D 堆叠拖动改纯 Direct-DOM ref
- [x] 版本号递增至 `v2.0.3`（`versionCode 8`）
