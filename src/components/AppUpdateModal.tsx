import { Download, Sparkles, X } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';
import type { ReleaseUpdateInfo } from '../state/app-updater';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';

interface AppUpdateModalProps {
  open: boolean;
  currentVersion: string;
  release: ReleaseUpdateInfo | null;
  downloading: boolean;
  downloadProgress: number;
  errorMessage?: string | null;
  onUpdateNow: () => void;
  onClose: () => void;
}

export function AppUpdateModal({
  open,
  currentVersion,
  release,
  downloading,
  downloadProgress,
  errorMessage,
  onUpdateNow,
  onClose,
}: AppUpdateModalProps) {
  useBackHandler(open && !downloading, onClose);
  useScrollLock(open);

  if (!open || !release) return null;

  const sizeMb = release.apkSize > 0 ? `${(release.apkSize / (1024 * 1024)).toFixed(1)} MB` : '';

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="发现新版本"
      onClick={() => {
        if (!downloading) onClose();
      }}
    >
      <div
        className="modal-card lg-sheet anim-modal"
        style={{ maxWidth: 380, padding: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-title" style={{ flexShrink: 0, marginBottom: 10 }}>
          <div className="row" style={{ gap: 6 }}>
            <Sparkles size={16} color="var(--accent-gold)" />
            <span>发现新版本 {release.tagName}</span>
          </div>
          {!downloading && (
            <button type="button" aria-label="关闭更新提示" className="lg-pill icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>

        <div
          className="row-between lg-surface"
          style={{ padding: '8px 11px', borderRadius: 12, marginBottom: 10, fontSize: '0.75rem' }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>
            v{currentVersion} → <strong style={{ color: 'var(--accent-gold)' }}>{release.tagName}</strong>
          </span>
          {sizeMb && (
            <span style={{ color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace" }}>
              {sizeMb}
            </span>
          )}
        </div>

        <div
          className="lg-surface hide-scrollbar"
          style={{
            padding: '10px 12px',
            borderRadius: 14,
            maxHeight: 200,
            overflowY: 'auto',
            fontSize: '0.78rem',
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            whiteSpace: 'pre-wrap',
            marginBottom: 12,
          }}
        >
          {release.releaseNotes || '优化应用稳定性与交互细节，推荐立即覆盖安装（完整保留现有原图馆藏）。'}
        </div>

        {downloading && (
          <div style={{ marginBottom: 12 }}>
            <div className="row-between" style={{ fontSize: '0.73rem', marginBottom: 5 }}>
              <span style={{ color: 'var(--text-secondary)' }}>正在下载安装包...</span>
              <strong style={{ color: 'var(--accent-gold)', fontFamily: "'JetBrains Mono', monospace" }}>
                {Math.min(100, Math.max(0, Math.round(downloadProgress)))}%
              </strong>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.min(100, Math.max(2, downloadProgress))}%` }}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            style={{
              fontSize: '0.74rem',
              color: '#f87171',
              marginBottom: 10,
              lineHeight: 1.5,
            }}
          >
            {errorMessage}
          </div>
        )}

        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="lg-pill lg-surface"
            style={{ flex: 1, padding: '10px 12px', fontSize: '0.8rem' }}
            disabled={downloading}
            onClick={() => {
              void triggerLightHaptic();
              onClose();
            }}
          >
            稍后再说
          </button>

          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1.3, padding: '10px 12px', fontSize: '0.8rem' }}
            disabled={downloading}
            onClick={() => {
              void triggerLightHaptic();
              onUpdateNow();
            }}
          >
            <Download size={15} />
            <span>{downloading ? '下载中...' : '立即更新'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
