import {
  ArchiveRestore,
  HardDriveDownload,
  LockOpen,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Vibrate,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { streamLibraryZip } from '../media/backup-archive';
import { createDeviceFileSink, timestampForFileName } from '../media/device-export';
import { triggerLightHaptic } from '../media/haptics';
import { luminaMediaBridge, type LuminaPermissionsStatus } from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type { FsAdapter } from '../storage/platform-fs';
import type { AppSettings, HapticLevel, LibrarySnapshot, ThemeMode } from '../types/library';

interface SettingsBackupModalProps {
  open: boolean;
  fs: FsAdapter;
  snapshot: LibrarySnapshot;
  totalRawBytes: number;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onRestoreFile: (
    file: File,
    mode: 'replace' | 'merge',
    onProgress?: (pct: number) => void
  ) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SettingsBackupModal({
  open,
  fs,
  snapshot,
  totalRawBytes,
  onClose,
  onUpdateSettings,
  onRestoreFile,
  onNotify,
}: SettingsBackupModalProps) {
  const s = snapshot.settings;
  const [title, setTitle] = useState(s.galleryTitle);
  const [subtitle, setSubtitle] = useState(s.gallerySubtitle);
  const [author, setAuthor] = useState(s.photographerName);
  const [progress, setProgress] = useState<number | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [perms, setPerms] = useState<LuminaPermissionsStatus>({
    photos: 'all',
    mediaLocation: true,
    camera: true,
    isNative: false,
  });
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(open, onClose);
  useScrollLock(open);

  const refreshPerms = async () => {
    const status = await luminaMediaBridge.getPermissionsStatus();
    setPerms(status);
  };

  useEffect(() => {
    if (open) {
      setTitle(s.galleryTitle);
      setSubtitle(s.gallerySubtitle);
      setAuthor(s.photographerName);
      setProgress(null);
      void refreshPerms();
    }
  }, [open, s.galleryTitle, s.gallerySubtitle, s.photographerName]);

  if (!open) return null;

  const handleSaveIdentity = async () => {
    await onUpdateSettings({
      galleryTitle: title.trim() || '流光影集',
      gallerySubtitle: subtitle.trim() || 'PRIVATE DARKROOM',
      photographerName: author.trim() || '私人摄影馆藏',
    });
    onNotify('展厅名称与署名已保存');
  };

  const handleRequestAllPermissions = async () => {
    const updated = await luminaMediaBridge.requestAppPermissions('all');
    setPerms(updated);
    if (updated.photos === 'all' && updated.mediaLocation && updated.camera) {
      onNotify('全部相册、原图 GPS 足迹与相机权限已完整就绪');
    } else {
      onNotify('可在系统权限设置中将相册权限设为“始终全部允许”');
    }
  };

  const handleExportBackup = async () => {
    setProgress(2);
    try {
      const fileName = `LuminaFolio_LosslessBackup_${timestampForFileName()}.zip`;
      const sink = createDeviceFileSink(fileName, 'application/zip');
      await streamLibraryZip(
        fs,
        snapshot,
        async (chunk) => {
          await sink.write(chunk);
        },
        (pct) => setProgress(pct)
      );
      const res = await sink.finish();
      onNotify(`无损备份包已导出至 ${res.displayPath}`);
    } catch (err) {
      onNotify(`备份失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setTimeout(() => setProgress(null), 900);
    }
  };

  const handleRestoreFile = async (file?: File) => {
    if (!file) return;
    setProgress(5);
    try {
      await onRestoreFile(file, restoreMode, (pct) => setProgress(pct));
      onNotify('无损备份包已完整校验并恢复至馆藏！');
    } catch (err) {
      onNotify(`恢复已安全中止（现有馆藏毫发无损）：${err instanceof Error ? err.message : '格式错误'}`);
    } finally {
      setTimeout(() => setProgress(null), 900);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const totalMb = (totalRawBytes / (1024 * 1024)).toFixed(2);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card lg-sheet anim-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title" style={{ flexShrink: 0 }}>
          <span>暗房设置 · 权限与无损备份</span>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-scroll-body hide-scrollbar">
          <div className="stat-tiles">
            <div className="stat-tile lg-surface">
              <strong>{snapshot.photos.length}</strong>
              <small>馆藏原图 (幅)</small>
            </div>
            <div className="stat-tile lg-surface">
              <strong>{snapshot.albums.length}</strong>
              <small>专题影集 (组)</small>
            </div>
            <div className="stat-tile lg-surface">
              <strong>{totalMb}</strong>
              <small>无损体积 (MB)</small>
            </div>
          </div>

          {/* ==================== THEME & HAPTICS ==================== */}
          <span className="field-label">深浅液态玻璃外观 & 触觉震动模式</span>
          <div className="lg-surface" style={{ padding: 11, borderRadius: 16, marginBottom: 8 }}>
            <div className="row-between" style={{ marginBottom: 9 }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>界面主题风格</span>
              <div className="row" style={{ gap: 5 }}>
                {(
                  [
                    ['dark', '暗夜黑曜', Moon],
                    ['light', '晨雾冰晶', Sun],
                    ['system', '跟随系统', Smartphone],
                  ] as Array<[ThemeMode, string, typeof Moon]>
                ).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`lg-pill ${s.themeMode === mode ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                    onClick={() => void onUpdateSettings({ themeMode: mode })}
                  >
                    <Icon size={12} /> {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="row-between">
              <span style={{ fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Vibrate size={14} /> 震动反馈
              </span>
              <div className="row" style={{ gap: 5 }}>
                {(
                  [
                    ['off', '关闭'],
                    ['soft', '轻柔'],
                    ['medium', '标准'],
                    ['strong', '强劲'],
                  ] as Array<[HapticLevel, string]>
                ).map(([lv, label]) => (
                  <button
                    key={lv}
                    type="button"
                    className={`lg-pill ${s.hapticLevel === lv ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                    onClick={async () => {
                      await onUpdateSettings({ hapticLevel: lv });
                      void triggerLightHaptic();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ==================== PERMISSION MANAGEMENT CENTER ==================== */}
          <span className="field-label">权限与相册直通管理（访问所有照片 / 足迹 / 相机）</span>
          <div className="lg-surface" style={{ padding: 12, borderRadius: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.76rem' }}>
              <div className="row-between">
                <span>相册全部原图与实况访问</span>
                <strong
                  style={{
                    color:
                      perms.photos === 'all'
                        ? '#34d399'
                        : perms.photos === 'limited'
                          ? '#fbbf24'
                          : '#f87171',
                  }}
                >
                  {perms.photos === 'all'
                    ? '已允许全部照片'
                    : perms.photos === 'limited'
                      ? '仅部分选定照片'
                      : '未授权'}
                </strong>
              </div>
              <div className="row-between">
                <span>照片原始 GPS 足迹读取</span>
                <strong style={{ color: perms.mediaLocation ? '#34d399' : '#fbbf24' }}>
                  {perms.mediaLocation ? '已开启' : '未授权'}
                </strong>
              </div>
              <div className="row-between">
                <span>本地相机全像素直拍</span>
                <strong style={{ color: perms.camera ? '#34d399' : '#fbbf24' }}>
                  {perms.camera ? '已开启' : '未授权'}
                </strong>
              </div>
            </div>

            <div className="row" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="lg-pill lg-pill-gold"
                style={{ flex: 1, fontSize: '0.74rem' }}
                onClick={() => void handleRequestAllPermissions()}
              >
                <LockOpen size={13} /> 一键申请全部权限
              </button>
              <button
                type="button"
                className="lg-pill"
                style={{ fontSize: '0.74rem' }}
                onClick={() => void luminaMediaBridge.openSystemPermissionSettings()}
              >
                系统权限设置
              </button>
            </div>
          </div>

          <span className="field-label">展厅标题与摄影师署名</span>
          <div className="row" style={{ marginBottom: 8 }}>
            <input
              type="text"
              className="glass-input"
              style={{ flex: 1 }}
              value={title}
              placeholder="展厅主标题"
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              type="text"
              className="glass-input"
              style={{ flex: 1 }}
              value={author}
              placeholder="摄影师署名"
              onChange={(e) => setAuthor(e.target.value)}
            />
          </div>
          <div className="row">
            <input
              type="text"
              className="glass-input"
              style={{ flex: 1 }}
              value={subtitle}
              placeholder="顶部英文刊头副标题"
              onChange={(e) => setSubtitle(e.target.value)}
            />
            <button type="button" className="lg-pill lg-pill-gold" onClick={() => void handleSaveIdentity()}>
              保存署名
            </button>
          </div>

          <span className="field-label">入馆仪式与暗房放映厅偏好</span>
          <div
            className="row-between lg-surface"
            style={{ padding: '10px 13px', borderRadius: 16, marginBottom: 8 }}
          >
            <div>
              <div style={{ fontSize: '0.83rem', fontWeight: 600 }}>导入原图后自动弹出“拍摄感受”弹窗</div>
              <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>
                关闭后导入仍会绽放流光礼花，背面手记可随时补写
              </div>
            </div>
            <button
              type="button"
              aria-label="自动弹出拍摄感受弹窗开关"
              className={`switch ${s.autoPopupFeelingOnImport ? 'on' : ''}`}
              onClick={() => void onUpdateSettings({ autoPopupFeelingOnImport: !s.autoPopupFeelingOnImport })}
            />
          </div>

          <div className="row-between lg-surface" style={{ padding: '10px 13px', borderRadius: 16 }}>
            <span style={{ fontSize: '0.82rem' }}>暗房放映厅切换间隔</span>
            <div className="row">
              {([3, 5, 8] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`lg-pill ${s.slideshowIntervalSec === sec ? 'active' : ''}`}
                  style={{ padding: '4px 10px' }}
                  onClick={() => void onUpdateSettings({ slideshowIntervalSec: sec })}
                >
                  {sec} 秒
                </button>
              ))}
            </div>
          </div>

          <span className="field-label">一键本地无损备份包 / OPPO 换机迁移</span>
          <div className="lg-surface" style={{ padding: 13, borderRadius: 18 }}>
            <div className="row" style={{ marginBottom: 10, fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              <ShieldCheck size={16} color="var(--accent-gold)" />
              <span>
                零压缩二进制直存，将全部 100% 原图、实况视频流、影集、足迹与 3D 背面排版打包为单一 .zip 文件。
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={progress !== null}
                onClick={() => void handleExportBackup()}
              >
                <HardDriveDownload size={16} /> 导出无损备份包 (.zip)
              </button>

              <div className="row" style={{ width: '100%' }}>
                <select
                  aria-label="恢复模式"
                  className="glass-select"
                  style={{ width: 'auto', flex: '0 0 auto', padding: '7px 10px', fontSize: '0.75rem' }}
                  value={restoreMode}
                  onChange={(e) => setRestoreMode(e.target.value as 'merge' | 'replace')}
                >
                  <option value="merge">合并恢复</option>
                  <option value="replace">完整覆盖恢复</option>
                </select>

                <button
                  type="button"
                  className="lg-pill lg-surface"
                  style={{ flex: 1 }}
                  disabled={progress !== null}
                  onClick={() => restoreInputRef.current?.click()}
                >
                  <ArchiveRestore size={15} /> 选择备份包恢复
                </button>
              </div>
            </div>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".zip,application/zip"
              style={{ display: 'none' }}
              onChange={(e) => void handleRestoreFile(e.target.files?.[0])}
            />

            {progress !== null && (
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
