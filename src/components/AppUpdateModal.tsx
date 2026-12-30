import { Copy, Download, ExternalLink, FileText, RefreshCw, Sparkles, X } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';
import { SpringModal } from '../motion/spring';
import { parseReleaseNotes, type ReleaseUpdateInfo } from '../state/app-updater';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import {
  RollingNumber,
  RollingNumberGroup,
  splitSpeedForRolling,
} from './RollingNumber';

interface AppUpdateModalProps {
  open: boolean;
  currentVersion: string;
  release: ReleaseUpdateInfo | null;
  downloading: boolean;
  downloadProgress: number;
  downloadStage?: 'probing' | 'downloading' | 'done';
  downloadedBytes?: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  errorMessage?: string | null;
  downloadFailed?: boolean;
  onUpdateNow: () => void;
  onCancelDownload?: () => void;
  onOpenInBrowser?: () => void;
  onCopyDownloadLink?: () => void;
  onClose: () => void;
}

function bytesToMbNum(bytes?: number): number {
  if (!bytes || bytes <= 0) return 0;
  return Number((bytes / (1024 * 1024)).toFixed(1));
}

function formatPublishedDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function AppUpdateModal({
  open,
  currentVersion,
  release,
  downloading,
  downloadProgress,
  downloadStage,
  downloadedBytes = 0,
  totalBytes = 0,
  speedBytesPerSec = 0,
  errorMessage,
  downloadFailed = false,
  onUpdateNow,
  onCancelDownload,
  onOpenInBrowser,
  onCopyDownloadLink,
  onClose,
}: AppUpdateModalProps) {
  useBackHandler(open && !downloading, onClose);
  useScrollLock(open);

  const isVisible = Boolean(open && release);
  const sizeMb = release && release.apkSize > 0 ? `${(release.apkSize / (1024 * 1024)).toFixed(1)} MB` : '';
  const dateText = formatPublishedDate(release?.publishedAt);
  const parsed = release ? parseReleaseNotes(release.releaseNotes) : { headline: '', items: [] };

  return (
    <SpringModal
      open={isVisible}
      onClose={onClose}
      closeOnBackdrop={!downloading}
      role="dialog"
      ariaModal={true}
      ariaLabel="发现新版本"
      cardStyle={{ maxWidth: 388, padding: 16 }}
    >
      {release && (
        <>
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
          <span style={{ color: 'var(--text-muted)', fontFamily: "'JetBrains Mono', monospace", fontSize: '0.7rem' }}>
            {[dateText, sizeMb].filter(Boolean).join(' · ')}
          </span>
        </div>

        <div
          className="row-between"
          style={{ marginBottom: 6, fontSize: '0.72rem', color: 'var(--text-muted)' }}
        >
          <span className="row" style={{ gap: 4 }}>
            <FileText size={12} color="var(--accent-gold)" />
            <span>本次更新说明</span>
          </span>
          <span>覆盖安装不丢数据</span>
        </div>

        <div
          className="lg-surface hide-scrollbar"
          style={{
            padding: '10px 12px',
            borderRadius: 14,
            maxHeight: 220,
            overflowY: 'auto',
            fontSize: '0.77rem',
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            marginBottom: 12,
          }}
        >
          {parsed.headline && (
            <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
              {parsed.headline}
            </div>
          )}
          {parsed.items.length > 0 ? (
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {parsed.items.map((item, idx) => (
                <li key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: 'var(--accent-gold)',
                      marginTop: 7,
                      flexShrink: 0,
                    }}
                  />
                  <span>
                    {item.lead && (
                      <strong style={{ color: 'var(--text-primary)' }}>{item.lead}：</strong>
                    )}
                    {item.text}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div>优化应用稳定性与交互细节，推荐立即覆盖安装（完整保留现有馆藏）。</div>
          )}
        </div>

        {downloading && (
          <div style={{ marginBottom: 12 }}>
            <RollingNumberGroup>
              <div className="row-between" style={{ fontSize: '0.73rem', marginBottom: 5, gap: 6 }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {downloadStage === 'probing' ? (
                    '正在测速优选高速节点...'
                  ) : downloadedBytes > 0 ? (
                    (() => {
                      const effectiveTotal = totalBytes > 0 ? totalBytes : release.apkSize;
                      const speedParts = splitSpeedForRolling(speedBytesPerSec);
                      return (
                        <>
                          <RollingNumber
                            value={bytesToMbNum(downloadedBytes)}
                            suffix=" MB"
                            format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                          />
                          {effectiveTotal > 0 && (
                            <>
                              {' / '}
                              <RollingNumber
                                value={bytesToMbNum(effectiveTotal)}
                                suffix=" MB"
                                format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                              />
                            </>
                          )}
                          {speedParts && (
                            <>
                              {' · '}
                              <RollingNumber
                                value={speedParts.value}
                                suffix={` ${speedParts.unit}`}
                                format={{
                                  minimumFractionDigits: speedParts.fractionDigits,
                                  maximumFractionDigits: speedParts.fractionDigits,
                                }}
                              />
                            </>
                          )}
                        </>
                      );
                    })()
                  ) : (
                    '正在连接高速节点...'
                  )}
                </span>
                <strong style={{ color: 'var(--accent-gold)', fontFamily: "'JetBrains Mono', monospace" }}>
                  {downloadStage === 'probing' ? (
                    '测速中'
                  ) : (
                    <RollingNumber
                      value={Math.min(100, Math.max(0, Math.round(downloadProgress)))}
                      suffix="%"
                    />
                  )}
                </strong>
              </div>
            </RollingNumberGroup>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${
                    downloadStage === 'probing'
                      ? 8
                      : Math.min(100, Math.max(2, downloadProgress))
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="lg-surface"
            style={{
              padding: '9px 11px',
              borderRadius: 12,
              border: '0.6px solid rgba(248, 113, 113, 0.45)',
              fontSize: '0.74rem',
              color: 'var(--text-primary)',
              marginBottom: 10,
              lineHeight: 1.55,
            }}
          >
            <div style={{ color: '#f87171', fontWeight: 600 }}>
              {downloadFailed ? '当前网络下载超时' : '无法完成安装'}
            </div>
            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{errorMessage}</div>
          </div>
        )}

        {downloadFailed && !downloading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%', padding: '10px 12px', fontSize: '0.8rem' }}
              onClick={() => {
                void triggerLightHaptic();
                onUpdateNow();
              }}
            >
              <RefreshCw size={14} />
              <span>重试下载</span>
            </button>

            <div className="row" style={{ gap: 7 }}>
              {onOpenInBrowser && (
                <button
                  type="button"
                  className="lg-pill lg-surface"
                  style={{ flex: 1, padding: '9px 10px', fontSize: '0.76rem' }}
                  onClick={() => {
                    void triggerLightHaptic();
                    onOpenInBrowser();
                  }}
                >
                  <ExternalLink size={13} />
                  <span>在浏览器中打开下载</span>
                </button>
              )}

              {onCopyDownloadLink && (
                <button
                  type="button"
                  className="lg-pill lg-surface"
                  style={{ flex: 1, padding: '9px 10px', fontSize: '0.76rem' }}
                  onClick={() => {
                    void triggerLightHaptic();
                    onCopyDownloadLink();
                  }}
                >
                  <Copy size={13} />
                  <span>复制下载链接</span>
                </button>
              )}
            </div>
          </div>
        ) : downloading ? (
          <div className="row" style={{ gap: 8 }}>
            {onCancelDownload && (
              <button
                type="button"
                className="lg-pill lg-surface"
                style={{ flex: 1, padding: '10px 12px', fontSize: '0.78rem' }}
                onClick={() => {
                  void triggerLightHaptic();
                  onCancelDownload();
                }}
              >
                取消下载
              </button>
            )}
            {onOpenInBrowser && (
              <button
                type="button"
                className="lg-pill lg-surface"
                style={{ flex: 1.2, padding: '10px 12px', fontSize: '0.78rem' }}
                onClick={() => {
                  void triggerLightHaptic();
                  onCancelDownload?.();
                  onOpenInBrowser();
                }}
              >
                <ExternalLink size={13} />
                <span>改用浏览器下载</span>
              </button>
            )}
          </div>
        ) : (
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="lg-pill lg-surface"
              style={{ flex: 1, padding: '10px 12px', fontSize: '0.8rem' }}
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
              onClick={() => {
                void triggerLightHaptic();
                onUpdateNow();
              }}
            >
              <Download size={15} />
              <span>立即更新</span>
            </button>
          </div>
        )}
        </>
      )}
    </SpringModal>
  );
}
