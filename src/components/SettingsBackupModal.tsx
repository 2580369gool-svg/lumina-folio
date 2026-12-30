import {
  ChevronDown,
  ChevronUp,
  LockOpen,
  Moon,
  RefreshCw,
  Settings,
  Smartphone,
  Sun,
  Vibrate,
} from 'lucide-react';
import { m } from 'motion/react';
import { memo, useEffect, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { SPRING_COLLAPSE } from '../motion/spring';
import { luminaMediaBridge, type LuminaPermissionsStatus } from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import type { LibraryStorageStats } from '../storage/library-repo';
import type { AppSettings, HapticLevel, LibrarySnapshot, ThemeMode } from '../types/library';
import { RollingNumber, RollingNumberGroup } from './RollingNumber';

interface SettingsBackupModalProps {
  open?: boolean;
  /** Whether this keep-alive tab is currently the active foreground page (controls back-gesture & permission refresh). */
  active?: boolean;
  snapshot: LibrarySnapshot;
  storageStats: LibraryStorageStats;
  currentVersion?: string;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onSwitchTheme?: (mode: ThemeMode) => void;
  onNotify: (msg: string) => void;
}

function formatMb(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  if (mb >= 100) return mb.toFixed(1);
  return mb.toFixed(2);
}

export const SettingsPageView = memo(function SettingsPageView({
  open = true,
  active,
  snapshot,
  storageStats,
  currentVersion = '2.2.1',
  checkingUpdate = false,
  onCheckUpdate,
  onClose,
  onUpdateSettings,
  onSwitchTheme,
  onNotify,
}: SettingsBackupModalProps) {
  const isActive = active ?? open;
  const s = snapshot.settings;
  const [title, setTitle] = useState(s.galleryTitle);
  const [subtitle, setSubtitle] = useState(s.gallerySubtitle);
  const [author, setAuthor] = useState(s.photographerName);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [perms, setPerms] = useState<LuminaPermissionsStatus>({
    photos: 'all',
    mediaLocation: true,
    camera: true,
    isNative: false,
  });

  // Back gesture from the top-level Settings page returns to the Gallery tab cleanly.
  useBackHandler(isActive, onClose);

  const refreshPerms = async () => {
    const status = await luminaMediaBridge.getPermissionsStatus();
    setPerms(status);
  };

  useEffect(() => {
    if (isActive) {
      setTitle(s.galleryTitle);
      setSubtitle(s.gallerySubtitle);
      setAuthor(s.photographerName);
      setIdentityOpen(false);
      void refreshPerms();
    }
  }, [isActive, s.galleryTitle, s.gallerySubtitle, s.photographerName]);

  if (!open) return null;

  const handleSaveIdentity = async () => {
    await onUpdateSettings({
      galleryTitle: title.trim() || '流光影集',
      gallerySubtitle: subtitle.trim() || 'PRIVATE DARKROOM',
      photographerName: author.trim() || '私人摄影馆藏',
    });
    setIdentityOpen(false);
    onNotify('展厅名称与署名已保存');
  };

  const handleRequestAllPermissions = async () => {
    const updated = await luminaMediaBridge.requestAppPermissions('all');
    setPerms(updated);
    if (updated.photos === 'all' && updated.camera) {
      onNotify('相册与相机权限已完整就绪');
    } else {
      onNotify('可在系统权限设置中设为“全部允许”');
    }
  };

  const occupiedMbNum = Math.max(0, storageStats.appOccupiedBytes) / (1024 * 1024);
  const savedMbNum = Math.max(0, storageStats.savedBytes) / (1024 * 1024);
  const occupiedDigits = occupiedMbNum >= 100 ? 1 : 2;
  const savedDigits = savedMbNum >= 100 ? 1 : 2;
  const savedMb = formatMb(storageStats.savedBytes);
  const permSummary =
    perms.photos === 'all' && perms.camera
      ? '相册全部 · 相机已开'
      : perms.photos === 'limited'
        ? '仅部分照片权限'
        : '部分权限未开启';
  const permOk = perms.photos === 'all' && perms.camera;

  return (
    <section className="settings-page-shell anim-reveal" aria-label="设置页面">
      <div className="spectrum-head">
        <div className="row-between">
          <div className="row" style={{ gap: 7 }}>
            <Settings size={17} color="var(--accent-gold)" />
            <h2 className="spectrum-title">设置</h2>
          </div>
          <span className="spectrum-count">v{currentVersion}</span>
        </div>
        <span className="spectrum-sub">馆藏空间、液态外观、触觉反馈与系统权限</span>
      </div>

      <div className="settings-page-stack">
        {/* 1. Storage Summary */}
        <span className="settings-section-label">馆藏与空间</span>
        <div className="lg-surface settings-card">
          <RollingNumberGroup>
            <div className="stat-tiles" style={{ gap: 6 }}>
              <div style={{ textAlign: 'center' }}>
                <strong style={{ display: 'block', fontSize: '1.08rem', fontFamily: "'JetBrains Mono', monospace" }}>
                  <RollingNumber value={storageStats.totalCount} />
                </strong>
                <small style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>馆藏 (幅)</small>
              </div>
              <div style={{ textAlign: 'center' }}>
                <strong style={{ display: 'block', fontSize: '1.08rem', fontFamily: "'JetBrains Mono', monospace" }}>
                  <RollingNumber
                    value={Number(occupiedMbNum.toFixed(occupiedDigits))}
                    format={{ minimumFractionDigits: occupiedDigits, maximumFractionDigits: occupiedDigits }}
                  />
                </strong>
                <small style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>本机实占 (MB)</small>
              </div>
              <div style={{ textAlign: 'center' }}>
                <strong style={{ display: 'block', fontSize: '1.08rem', fontFamily: "'JetBrains Mono', monospace", color: 'var(--accent-gold)' }}>
                  <RollingNumber
                    value={Number(savedMbNum.toFixed(savedDigits))}
                    format={{ minimumFractionDigits: savedDigits, maximumFractionDigits: savedDigits }}
                  />
                </strong>
                <small style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>已省空间 (MB)</small>
              </div>
            </div>
          </RollingNumberGroup>
          <div
            style={{
              marginTop: 10,
              paddingTop: 8,
              borderTop: '0.5px solid rgba(148, 163, 184, 0.16)',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              textAlign: 'center',
            }}
          >
            本地副本 {storageStats.localCopyCount} 幅 · 相册引用 {storageStats.uriRefCount} 幅
            {storageStats.savedBytes > 0 ? `（已省约 ${savedMb} MB）` : ''}
          </div>
        </div>

        {/* 2. Appearance & Haptics */}
        <span className="settings-section-label">观感与触觉</span>
        <div className="lg-surface settings-card" style={{ gap: 12 }}>
          <div className="row-between">
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>外观</span>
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
                  style={{ padding: '5px 10px', fontSize: '0.73rem' }}
                  onClick={() => {
                    void triggerLightHaptic();
                    if (onSwitchTheme) {
                      onSwitchTheme(mode);
                    } else {
                      void onUpdateSettings({ themeMode: mode });
                    }
                  }}
                >
                  <Icon size={12} /> {label}
                </button>
              ))}
            </div>
          </div>

          <div className="row-between">
            <span style={{ fontSize: '0.82rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Vibrate size={14} /> 震动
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
                  style={{ padding: '5px 10px', fontSize: '0.73rem' }}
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

        {/* 3. Gallery & Playback Preferences */}
        <span className="settings-section-label">展厅与放映</span>
        <div className="lg-surface settings-card" style={{ gap: 12 }}>
          <div className="row-between">
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>入馆后弹出拍摄感受</span>
            <button
              type="button"
              aria-label="自动弹出拍摄感受弹窗开关"
              className={`switch ${s.autoPopupFeelingOnImport ? 'on' : ''}`}
              onClick={() => void onUpdateSettings({ autoPopupFeelingOnImport: !s.autoPopupFeelingOnImport })}
            />
          </div>

          <div className="row-between">
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>放映切换间隔</span>
            <div className="row" style={{ gap: 5 }}>
              {([3, 5, 8] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`lg-pill ${s.slideshowIntervalSec === sec ? 'active' : ''}`}
                  style={{ padding: '5px 11px', fontSize: '0.73rem' }}
                  onClick={() => void onUpdateSettings({ slideshowIntervalSec: sec })}
                >
                  {sec} 秒
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              paddingTop: 10,
              borderTop: '0.5px solid rgba(148, 163, 184, 0.14)',
            }}
          >
            <button
              type="button"
              className="row-between"
              style={{
                width: '100%',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
              }}
              onClick={() => setIdentityOpen((v) => !v)}
            >
              <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>展厅标题与署名</span>
              <span className="row" style={{ gap: 4, fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                <span>{s.galleryTitle || '流光影集'}</span>
                {identityOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </span>
            </button>

            {identityOpen && (
              <m.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={SPRING_COLLAPSE}
                style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}
              >
                <div className="row">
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
                    placeholder="顶部英文副标题"
                    onChange={(e) => setSubtitle(e.target.value)}
                  />
                  <button type="button" className="lg-pill lg-pill-gold" onClick={() => void handleSaveIdentity()}>
                    保存
                  </button>
                </div>
              </m.div>
            )}
          </div>
        </div>

        {/* 4. Permissions & Version */}
        <span className="settings-section-label">系统权限与版本</span>
        <div className="lg-surface settings-card" style={{ gap: 10 }}>
          <div className="row-between">
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>相册与相机权限</span>
            <strong style={{ fontSize: '0.73rem', color: permOk ? '#34d399' : '#fbbf24' }}>
              {permSummary}
            </strong>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="lg-pill lg-pill-gold"
              style={{ flex: 1, fontSize: '0.74rem', padding: '7px 10px' }}
              onClick={() => void handleRequestAllPermissions()}
            >
              <LockOpen size={12} /> 申请权限
            </button>
            <button
              type="button"
              className="lg-pill"
              style={{ fontSize: '0.74rem', padding: '7px 12px' }}
              onClick={() => void luminaMediaBridge.openSystemPermissionSettings()}
            >
              系统设置
            </button>
          </div>

          {onCheckUpdate && (
            <div
              className="row-between"
              style={{
                marginTop: 2,
                paddingTop: 10,
                borderTop: '0.5px solid rgba(148, 163, 184, 0.14)',
              }}
            >
              <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>流光影集 v{currentVersion}</span>
              <button
                type="button"
                className="lg-pill lg-pill-gold"
                style={{ padding: '6px 12px', fontSize: '0.74rem' }}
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
          )}
        </div>
      </div>
    </section>
  );
});

/** Backward-compatible export alias for tests and existing imports. */
export const SettingsBackupModal = SettingsPageView;
