import { AlertTriangle, Trash2 } from 'lucide-react';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import { sanitizeImportedTitle } from '../storage/library-repo';
import type { PhotoItem } from '../types/library';

interface DeleteConfirmModalProps {
  open: boolean;
  photo: PhotoItem;
  thumbUrl?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteConfirmModal({
  open,
  photo,
  thumbUrl,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  useBackHandler(open, onCancel);
  useScrollLock(open);

  if (!open) return null;

  const cleanTitle = sanitizeImportedTitle(photo.backNote.title) || photo.collectionNumber;

  return (
    <div className="modal-overlay" style={{ zIndex: 95 }} onClick={onCancel}>
      <div
        className="modal-card lg-sheet anim-modal"
        style={{ maxWidth: 340, padding: 18 }}
        role="alertdialog"
        aria-label="确认移除作品"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ marginBottom: 10 }}>
          <AlertTriangle size={19} color="#f87171" />
          <strong style={{ fontSize: '0.96rem' }}>确认从馆藏移除这幅作品？</strong>
        </div>

        <div
          className="row lg-surface"
          style={{ padding: 9, borderRadius: 14, marginBottom: 12, flexWrap: 'nowrap' }}
        >
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt=""
              draggable={false}
              style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 600,
                fontSize: '0.84rem',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {cleanTitle}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {photo.collectionNumber} · {photo.width}×{photo.height} ·{' '}
              {(photo.byteSize / (1024 * 1024)).toFixed(1)} MB
            </div>
          </div>
        </div>

        <p style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          此操作仅将其从「流光影集」独立馆藏与 3D 背面手记中移除，<strong>绝不会删除您手机系统相册中的原始照片文件</strong>。
        </p>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="lg-pill" onClick={onCancel}>
            取消保留
          </button>
          <button
            type="button"
            className="lg-pill btn-danger"
            style={{
              background: 'rgba(239, 68, 68, 0.22)',
              fontWeight: 600,
              padding: '7px 13px',
            }}
            onClick={() => void onConfirm()}
          >
            <Trash2 size={13} /> 确认从馆藏移除
          </button>
        </div>
      </div>
    </div>
  );
}
