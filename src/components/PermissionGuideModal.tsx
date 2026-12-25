import { Camera, ImagePlus, ShieldAlert, X } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';

interface ImportActionSheetProps {
  open: boolean;
  onClose: () => void;
  onPickAlbum: () => void;
  onTakePhoto: () => void;
}

/**
 * Liquid Glass dual-option sheet invoked by tapping the center "+ 入馆" dock button.
 */
export function ImportActionSheet({
  open,
  onClose,
  onPickAlbum,
  onTakePhoto,
}: ImportActionSheetProps) {
  useBackHandler(open, onClose);
  useScrollLock(open);

  if (!open) return null;

  return (
    <div
      className="sheet-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="选择入馆方式"
      onClick={onClose}
    >
      <div className="sheet-panel lg-sheet import-action-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="sheet-title">
          <span>无损入馆</span>
          <button type="button" aria-label="关闭入馆菜单" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="import-action-grid">
          <button
            type="button"
            className="import-action-card lg-surface"
            onClick={() => {
              void triggerLightHaptic();
              onClose();
              onPickAlbum();
            }}
          >
            <span className="import-action-icon lg-pill-gold">
              <ImagePlus size={20} />
            </span>
            <strong>从相册导入</strong>
            <small>100% 原图字节 · 保留 GPS 与实况</small>
          </button>

          <button
            type="button"
            className="import-action-card lg-surface"
            onClick={() => {
              void triggerLightHaptic();
              onClose();
              onTakePhoto();
            }}
          >
            <span className="import-action-icon">
              <Camera size={20} />
            </span>
            <strong>调用相机拍摄</strong>
            <small>系统原生全像素直拍入馆</small>
          </button>
        </div>
      </div>
    </div>
  );
}

interface PermissionGuideModalProps {
  open: boolean;
  scope: 'photos' | 'camera';
  onOpenSettings: () => void;
  onClose: () => void;
}

/**
 * Liquid Glass guidance modal shown when Android reports "Don't ask again / Permanently Denied".
 */
export function PermissionGuideModal({
  open,
  scope,
  onOpenSettings,
  onClose,
}: PermissionGuideModalProps) {
  useBackHandler(open, onClose);
  useScrollLock(open);

  if (!open) return null;

  const isCamera = scope === 'camera';

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="需要开启系统权限"
      onClick={onClose}
    >
      <div
        className="modal-card lg-sheet anim-modal"
        style={{ maxWidth: 360, padding: 18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-title" style={{ marginBottom: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <ShieldAlert size={17} color="var(--accent-gold)" />
            <span>{isCamera ? '需要相机拍摄权限' : '需要相册原图读取权限'}</span>
          </div>
          <button type="button" aria-label="关闭权限引导" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: '0.8rem', lineHeight: 1.65, color: 'var(--text-secondary)', marginBottom: 14 }}>
          {isCamera
            ? '系统已禁止再次弹出相机授权框。请前往应用权限设置中开启“相机”权限，即可调用系统相机直拍原图入馆。'
            : '系统已禁止再次弹出相册授权框。请前往应用权限设置，将“照片和视频”设为“始终全部允许”，以无损读取原图、GPS 足迹与实况视频。'}
        </p>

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
            暂不开启
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1.3, padding: '10px 12px', fontSize: '0.8rem' }}
            onClick={() => {
              void triggerLightHaptic();
              onClose();
              onOpenSettings();
            }}
          >
            去设置开启
          </button>
        </div>
      </div>
    </div>
  );
}
