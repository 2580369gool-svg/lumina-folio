import { Camera, Clock, FileImage, Lock, MapPin, X } from 'lucide-react';
import { useState } from 'react';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import { getEffectivePhotoCoordinates, getPhotoStorageMode } from '../storage/library-repo';
import type { PhotoItem } from '../types/library';

interface PhotoExifDetailSheetProps {
  open: boolean;
  photo: PhotoItem;
  onClose: () => void;
  onLocateOnMap?: (photo: PhotoItem, pickMode: boolean) => void;
  onLockAsLocalCopy?: (photo: PhotoItem) => Promise<boolean>;
}

function formatFullTime(ts?: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function PhotoExifDetailSheet({
  open,
  photo,
  onClose,
  onLocateOnMap,
  onLockAsLocalCopy,
}: PhotoExifDetailSheetProps) {
  const [locking, setLocking] = useState(false);
  useBackHandler(open, onClose);
  useScrollLock(open);

  if (!open) return null;

  const ex = photo.exif;
  const coords = getEffectivePhotoCoordinates(photo);
  const storageMode = getPhotoStorageMode(photo);
  const mp = ((photo.width * photo.height) / 1_000_000).toFixed(1);
  const mb = (photo.byteSize / (1024 * 1024)).toFixed(2);

  const renderRow = (label: string, value?: string | number | null) => (
    <div
      className="row-between"
      style={{
        padding: '6px 0',
        borderBottom: '0.5px solid rgba(148, 163, 184, 0.14)',
        fontSize: '0.77rem',
      }}
    >
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <strong style={{ fontFamily: "'JetBrains Mono', monospace", textAlign: 'right', maxWidth: '66%' }}>
        {value !== undefined && value !== null && value !== '' ? value : '—'}
      </strong>
    </div>
  );

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet-panel lg-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="sheet-title">
          <span>作品完整档案 · {photo.collectionNumber}</span>
          <button
            type="button"
            aria-label="关闭详情"
            className="lg-pill icon-btn"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Camera size={13} /> 光学与曝光参数
        </span>
        <div className="lg-surface" style={{ padding: '6px 12px', borderRadius: 14 }}>
          {renderRow('相机品牌', ex.make)}
          {renderRow('机身型号', ex.model)}
          {renderRow('镜头规格', ex.lensModel)}
          {renderRow('物理焦距 / 等效 35mm', [ex.focalLength ? `${ex.focalLength}mm` : '', ex.focalLengthEquivalent ? `等效 ${ex.focalLengthEquivalent}mm` : ''].filter(Boolean).join(' · '))}
          {renderRow('光圈值', ex.fNumber ? `f/${ex.fNumber}` : undefined)}
          {renderRow('快门速度', ex.exposureTime)}
          {renderRow('感光度 ISO', ex.iso)}
          {renderRow('曝光补偿', ex.exposureBias !== undefined ? `${ex.exposureBias > 0 ? '+' : ''}${ex.exposureBias} EV` : undefined)}
          {renderRow('测光 / 白平衡', [ex.meteringMode, ex.whiteBalance].filter(Boolean).join(' · '))}
          {renderRow('闪光灯 / 固件', [ex.flash, ex.software].filter(Boolean).join(' · '))}
        </div>

        <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <FileImage size={13} /> 原图尺寸与馆藏存储
        </span>
        <div className="lg-surface" style={{ padding: '6px 12px', borderRadius: 14 }}>
          {renderRow('原始像素尺寸', `${photo.width} × ${photo.height} (${mp} MP)`)}
          {renderRow('1:1 原图字节体积', `${mb} MB (${photo.byteSize.toLocaleString()} B)`)}
          {renderRow('封装格式 / 色彩空间', [photo.mimeType, ex.colorSpace].filter(Boolean).join(' · '))}
          {renderRow('实况动态影像', photo.isLivePhoto ? '包含实况微视频流 (LIVE)' : '静态无损原图')}
          {renderRow('原文件名', photo.fileName)}
          {renderRow(
            '存储模式',
            storageMode === 'uri_ref'
              ? photo.originalMissing
                ? '相册引用（系统原图已失效）'
                : '相册引用（仅本地缩略图）'
              : '本地私密副本（原图常驻）'
          )}
          {storageMode === 'uri_ref' && !photo.originalMissing && onLockAsLocalCopy && (
            <div className="row" style={{ justifyContent: 'flex-end', padding: '8px 0 4px' }}>
              <button
                type="button"
                className="lg-pill lg-pill-gold"
                disabled={locking}
                onClick={async () => {
                  setLocking(true);
                  try {
                    await onLockAsLocalCopy(photo);
                  } finally {
                    setLocking(false);
                  }
                }}
              >
                <Lock size={12} /> {locking ? '锁存中...' : '私密锁存（保存本地副本）'}
              </button>
            </div>
          )}
        </div>

        <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Clock size={13} /> 时间与地理足迹
        </span>
        <div className="lg-surface" style={{ padding: '6px 12px', borderRadius: 14 }}>
          {renderRow('快门拍摄时间', formatFullTime(photo.capturedAt ?? ex.capturedAt))}
          {renderRow('无损入馆时间', formatFullTime(photo.importedAt))}
          {renderRow(
            'GPS 经纬度坐标',
            coords
              ? `${coords.latitude.toFixed(5)}°, ${coords.longitude.toFixed(5)}°${coords.isManual ? ' (手动标注)' : ''}`
              : '原图未记录 GPS'
          )}
          {onLocateOnMap && (
            <div className="row" style={{ justifyContent: 'flex-end', padding: '8px 0 4px' }}>
              {coords && (
                <button
                  type="button"
                  className="lg-pill lg-pill-gold"
                  onClick={() => {
                    onClose();
                    onLocateOnMap(photo, false);
                  }}
                >
                  <MapPin size={13} /> 在足迹地图查看
                </button>
              )}
              <button
                type="button"
                className="lg-pill"
                onClick={() => {
                  onClose();
                  onLocateOnMap(photo, true);
                }}
              >
                <MapPin size={13} /> {coords ? '重新校准足迹点' : '在地图手动标注拍摄位置'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
