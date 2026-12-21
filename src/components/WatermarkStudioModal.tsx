import { Download, Stamp, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { saveBlobToDevice, timestampForFileName } from '../media/device-export';
import { getExportExtensionForMime, renderWatermarkedBlob } from '../media/watermark-renderer';
import { useBackHandler } from '../state/back-stack';
import type { PhotoItem, WatermarkPreset } from '../types/library';
import { WatermarkBar, watermarkBarHeight, WatermarkFloating } from './WatermarkOverlay';

interface WatermarkStudioModalProps {
  open: boolean;
  presets: WatermarkPreset[];
  activePreset: WatermarkPreset;
  targetPhoto?: PhotoItem;
  thumbUrls: Record<string, string>;
  onClose: () => void;
  onSavePreset: (preset: WatermarkPreset) => Promise<void>;
  onReadOriginalBytes: (photo: PhotoItem) => Promise<Uint8Array>;
  onNotify: (msg: string) => void;
}

export function WatermarkStudioModal({
  open,
  presets,
  activePreset,
  targetPhoto,
  thumbUrls,
  onClose,
  onSavePreset,
  onReadOriginalBytes,
  onNotify,
}: WatermarkStudioModalProps) {
  const [draft, setDraft] = useState<WatermarkPreset>(activePreset);
  const [exporting, setExporting] = useState(false);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (open) setDraft({ ...activePreset });
  }, [open, activePreset]);

  if (!open) return null;

  const selectTemplatePreset = (preset: WatermarkPreset) => {
    setDraft({
      ...preset,
      customSignature: draft.customSignature || preset.customSignature,
      enabledInViewer: draft.enabledInViewer,
    });
  };

  const handleSaveSettings = async () => {
    await onSavePreset(draft);
    onNotify('水印预设已更新（馆藏原图保持 100% 纯净无损）');
    onClose();
  };

  const handleExportFullRes = async () => {
    if (!targetPhoto) return;
    setExporting(true);
    try {
      await onSavePreset(draft);
      const rawBytes = await onReadOriginalBytes(targetPhoto);
      const { blob, width, height } = await renderWatermarkedBlob(
        rawBytes,
        targetPhoto.mimeType,
        targetPhoto.exif,
        draft,
        targetPhoto.exif.orientation
      );
      const cleanBase = targetPhoto.fileName.replace(/\.[^.]+$/, '');
      const ext = getExportExtensionForMime(blob.type || targetPhoto.mimeType);
      const outName = `${cleanBase}_Lumina_${timestampForFileName()}.${ext}`;
      const savedPath = await saveBlobToDevice(blob, outName, { openShareSheet: true });
      onNotify(`已按 100% 原图分辨率 (${width}×${height}) 导出至 ${savedPath}`);
    } catch (err) {
      onNotify(`导出失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setExporting(false);
    }
  };

  const previewUrl = targetPhoto ? thumbUrls[targetPhoto.id] : '';
  const pW = 290;
  const pH = targetPhoto ? Math.round(pW * ((targetPhoto.height || 3) / (targetPhoto.width || 4))) : 200;
  const clampedPH = Math.min(240, Math.max(150, pH));
  const barH = watermarkBarHeight(draft, pW, clampedPH);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card lg-sheet anim-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">
          <div className="row">
            <Stamp size={18} color="#fde68a" />
            <span>非破坏性自定义水印工坊</span>
          </div>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Live Scaled Preview */}
        <div
          style={{
            background: 'rgba(0,0,0,0.42)',
            borderRadius: 18,
            padding: 14,
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: pW,
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: '0 14px 32px rgba(0,0,0,0.55)',
              background: '#12151f',
            }}
          >
            <div
              style={{
                width: pW,
                height: clampedPH,
                position: 'relative',
                background: 'linear-gradient(135deg, #d97706 0%, #1e3a8a 65%, #090d16 100%)',
              }}
            >
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              <WatermarkFloating
                preset={draft}
                exif={
                  targetPhoto?.exif ?? {
                    make: 'OPPO',
                    model: 'Find X9 Pro',
                    focalLengthEquivalent: 35,
                    fNumber: 1.8,
                    exposureTime: '1/250s',
                    iso: 100,
                    capturedAt: Date.now(),
                  }
                }
                mediaW={pW}
                mediaH={clampedPH}
              />
            </div>
            {barH > 0 && (
              <WatermarkBar
                preset={draft}
                exif={
                  targetPhoto?.exif ?? {
                    make: 'OPPO',
                    model: 'Find X9 Pro',
                    focalLengthEquivalent: 35,
                    fNumber: 1.8,
                    exposureTime: '1/250s',
                    iso: 100,
                    capturedAt: Date.now(),
                  }
                }
                width={pW}
                height={barH}
              />
            )}
          </div>
        </div>

        <span className="field-label">选择水印模板</span>
        <div className="row">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`lg-pill ${draft.id === p.id ? 'active' : ''}`}
              onClick={() => selectTemplatePreset(p)}
            >
              {p.name}
            </button>
          ))}
        </div>

        <span className="field-label">自定义摄影师签名 / 铭文</span>
        <input
          type="text"
          className="glass-input"
          placeholder="例如：SHOT BY TAOZHE · FIND X9 PRO"
          value={draft.customSignature}
          onChange={(e) => setDraft({ ...draft, customSignature: e.target.value })}
        />

        <span className="field-label">叠加参数选项</span>
        <div className="row">
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={draft.showCameraModel}
              onChange={(e) => setDraft({ ...draft, showCameraModel: e.target.checked })}
            />
            <span>机身型号</span>
          </label>
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={draft.showExifParams}
              onChange={(e) => setDraft({ ...draft, showExifParams: e.target.checked })}
            />
            <span>焦距 / 光圈 / 快门 / ISO</span>
          </label>
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={draft.showDate}
              onChange={(e) => setDraft({ ...draft, showDate: e.target.checked })}
            />
            <span>拍摄日期</span>
          </label>
        </div>

        {draft.templateId !== 'master-bar' && (
          <>
            <span className="field-label">水印位置</span>
            <div className="row">
              {(
                [
                  ['bottom-left', '左下角'],
                  ['bottom-center', '底部居中'],
                  ['bottom-right', '右下角'],
                ] as const
              ).map(([pos, label]) => (
                <button
                  key={pos}
                  type="button"
                  className={`lg-pill ${draft.position === pos ? 'active' : ''}`}
                  onClick={() => setDraft({ ...draft, position: pos })}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <div>
            <span className="field-label" style={{ marginTop: 0 }}>
              字号比例 ({Math.round(draft.fontScale * 100)}%)
            </span>
            <input
              type="range"
              className="glass-range"
              min={0.75}
              max={1.45}
              step={0.05}
              value={draft.fontScale}
              onChange={(e) => setDraft({ ...draft, fontScale: Number(e.target.value) })}
            />
          </div>
          <div>
            <span className="field-label" style={{ marginTop: 0 }}>
              不透明度 ({Math.round(draft.opacity * 100)}%)
            </span>
            <input
              type="range"
              className="glass-range"
              min={0.35}
              max={1}
              step={0.05}
              value={draft.opacity}
              onChange={(e) => setDraft({ ...draft, opacity: Number(e.target.value) })}
            />
          </div>
        </div>

        <div
          className="row-between lg-surface"
          style={{ padding: '10px 14px', borderRadius: 16, marginTop: 14 }}
        >
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>在 App 看图时叠加此水印</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              独立悬浮图层，绝不修改馆藏原图字节
            </div>
          </div>
          <button
            type="button"
            aria-label="在 App 看图时叠加水印"
            className={`switch ${draft.enabledInViewer ? 'on' : ''}`}
            onClick={() => setDraft({ ...draft, enabledInViewer: !draft.enabledInViewer })}
          />
        </div>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" className="lg-pill" onClick={() => void handleSaveSettings()}>
            保存水印预设
          </button>
          {targetPhoto && (
            <button
              type="button"
              className="btn-primary"
              disabled={exporting}
              onClick={() => void handleExportFullRes()}
            >
              <Download size={16} />
              <span>{exporting ? '正在合成 100% 原图...' : '导出 100% 原图带水印成品'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
