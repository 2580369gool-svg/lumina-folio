import {
  HardDrive,
  LockOpen,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  Vibrate,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { luminaMediaBridge, type LuminaPermissionsStatus } from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type { LibraryStorageStats } from '../storage/library-repo';
import type { AppSettings, HapticLevel, LibrarySnapshot, ThemeMode } from '../types/library';

interface SettingsBackupModalProps {
  open: boolean;
  snapshot: LibrarySnapshot;
  storageStats: LibraryStorageStats;
  currentVersion?: string;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onNotify: (msg: string) => void;
}

function formatMb(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  if (mb >= 100) return mb.toFixed(1);
  return mb.toFixed(2);
}

export function SettingsBackupModal({
  open,
  snapshot,
  storageStats,
  currentVersion = '2.0.1',
  checkingUpdate = false,
  onCheckUpdate,
  onClose,
  onUpdateSettings,
  onNotify,
}: SettingsBackupModalProps) {
  const s = snapshot.settings;
  const [title, setTitle] = useState(s.galleryTitle);
  const [subtitle, setSubtitle] = useState(s.gallerySubtitle);
  const [author, setAuthor] = useState(s.photographerName);
  const [perms, setPerms] = useState<LuminaPermissionsStatus>({
    photos: 'all',
    mediaLocation: true,
    camera: true,
    isNative: false,
  });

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

  const occupiedMb = formatMb(storageStats.appOccupiedBytes);
  const savedMb = formatMb(storageStats.savedBytes);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card lg-sheet anim-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title" style={{ flexShrink: 0 }}>
          <span>暗房设置 · 权限与存储</span>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-scroll-body hide-scrollbar">
          {/* ==================== STORAGE STATS (LOCAL COPY VS URI REF) ==================== */}
          <div className="stat-tiles">
            <div className="stat-tile lg-surface">
              <strong>{storageStats.totalCount}</strong>
              <small>
                馆藏总数 (幅)
              </small>
            </div>
            <div className="stat-tile lg-surface">
              <strong>{occupiedMb}</strong>
              <small>本 App 实占 (MB)</small>
            </div>
            <div className="stat-tile lg-surface">
              <strong style={{ color: 'var(--accent-gold)' }}>{savedMb}</strong>
              <small>已省空间 (MB)</small>
            </div>
          </div>

          <div
            className="lg-surface"
            style={{
              padding: '9px 12px',
              borderRadius: 14,
              marginTop: 8,
              fontSize: '0.73rem',
              lineHeight: 1.55,
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <HardDrive size={15} color="var(--accent-gold)" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div>
                本地副本 <strong>{storageStats.localCopyCount}</strong> 幅 · 相册引用{' '}
                <strong>{storageStats.uriRefCount}</strong> 幅
                {storageStats.savedBytes > 0 ? `（已为手机节省约 ${savedMb} MB）` : ''}
              </div>
              <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                新入馆照片默认仅存轻量缩略图并按需读取系统相册原图；单张作品可在大图「详情」中私密锁存为本地副本。
              </div>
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
              <span
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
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

          {/* ==================== IN-APP VERSION & UPDATE CHECK ==================== */}
          {onCheckUpdate && (
            <>
              <span className="field-label">应用版本与在线更新</span>
              <div
                className="row-between lg-surface"
                style={{ padding: '10px 13px', borderRadius: 16, marginBottom: 4 }}
              >
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>流光影集 v{currentVersion}</div>
                  <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>
                    自动检查 GitHub Releases 签名包，支持覆盖安装
                  </div>
                </div>
                <button
                  type="button"
                  className="lg-pill lg-pill-gold"
                  style={{ padding: '6px 11px', fontSize: '0.73rem' }}
                  disabled={checkingUpdate}
                  onClick={() => {
                    void triggerLightHaptic();
                    onCheckUpdate();
                  }}
                >
                  <RefreshCw size={12} />
                  <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
