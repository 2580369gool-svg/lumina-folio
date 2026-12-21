import { ArchiveRestore, HardDriveDownload, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { streamLibraryZip } from '../media/backup-archive';
import { createDeviceFileSink, timestampForFileName } from '../media/device-export';
import type { FsAdapter } from '../storage/platform-fs';
import { useBackHandler } from '../state/back-stack';
import type { AppSettings, LibrarySnapshot } from '../types/library';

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
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (open) {
      setTitle(s.galleryTitle);
      setSubtitle(s.gallerySubtitle);
      setAuthor(s.photographerName);
      setProgress(null);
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
        <div className="sheet-title">
          <span>暗房设置与一键无损换机备份</span>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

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
          style={{ padding: '11px 14px', borderRadius: 16, marginBottom: 8 }}
        >
          <div>
            <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>导入原图后自动弹出“拍摄感受”弹窗</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              关闭后导入仍会绽放流光礼花，背面手记可随时点开照片补写
            </div>
          </div>
          <button
            type="button"
            aria-label="自动弹出拍摄感受弹窗开关"
            className={`switch ${s.autoPopupFeelingOnImport ? 'on' : ''}`}
            onClick={() => void onUpdateSettings({ autoPopupFeelingOnImport: !s.autoPopupFeelingOnImport })}
          />
        </div>

        <div className="row-between lg-surface" style={{ padding: '10px 14px', borderRadius: 16 }}>
          <span style={{ fontSize: '0.84rem' }}>暗房放映厅呼吸切换节奏</span>
          <div className="row">
            {([3, 5, 8] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                className={`lg-pill ${s.slideshowIntervalSec === sec ? 'active' : ''}`}
                style={{ padding: '4px 11px' }}
                onClick={() => void onUpdateSettings({ slideshowIntervalSec: sec })}
              >
                {sec} 秒
              </button>
            ))}
          </div>
        </div>

        <span className="field-label">一键本地无损备份包 / OPPO 换机迁移</span>
        <div className="lg-surface" style={{ padding: 14, borderRadius: 18 }}>
          <div className="row" style={{ marginBottom: 10, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            <ShieldCheck size={16} color="#fde68a" />
            <span>
              采用零压缩二进制直存技术，将全部 100% 原图、影集、3D 背面排版与水印预设完整打包为单一 .zip 文件。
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
                style={{ width: 'auto', flex: '0 0 auto', padding: '7px 10px', fontSize: '0.76rem' }}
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
  );
}
