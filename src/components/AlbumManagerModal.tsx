import { FolderPlus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import type { Album, PhotoItem } from '../types/library';

interface AlbumManagerModalProps {
  open: boolean;
  albums: Album[];
  photos: PhotoItem[];
  onClose: () => void;
  onCreateAlbum: (name: string, description?: string) => Promise<Album>;
  onDeleteAlbum: (albumId: string) => Promise<void>;
  onSelectAlbum: (albumId: string) => void;
}

export function AlbumManagerModal({
  open,
  albums,
  photos,
  onClose,
  onCreateAlbum,
  onDeleteAlbum,
  onSelectAlbum,
}: AlbumManagerModalProps) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  useBackHandler(open, onClose);
  useScrollLock(open);

  if (!open) return null;

  const handleCreate = async () => {
    if (!name.trim()) return;
    await onCreateAlbum(name.trim(), desc.trim());
    setName('');
    setDesc('');
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card lg-sheet anim-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">
          <span>专题影集策展管理</span>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <span className="field-label">新建专题影集</span>
        <div className="row" style={{ marginBottom: 8 }}>
          <input
            type="text"
            className="glass-input"
            placeholder="影集名称（如：川西秋色 / 街头夜雨）"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="row">
          <input
            type="text"
            className="glass-input"
            style={{ flex: 1 }}
            placeholder="一句话序言（可选）"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          <button type="button" className="btn-primary" disabled={!name.trim()} onClick={() => void handleCreate()}>
            <FolderPlus size={16} /> 创建
          </button>
        </div>

        <span className="field-label">已有专题（删除影集不会删除里面的馆藏原图）</span>
        {albums.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>暂未建立专题影集。</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {albums.map((alb) => {
              const count = photos.filter((p) => p.albumIds.includes(alb.id)).length;
              return (
                <div
                  key={alb.id}
                  className="row-between lg-surface"
                  style={{ padding: '10px 14px', borderRadius: 16 }}
                >
                  <div
                    style={{ cursor: 'pointer', flex: 1 }}
                    onClick={() => {
                      onSelectAlbum(alb.id);
                      onClose();
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{alb.name}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      {count} 幅作品{alb.description ? ` · ${alb.description}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="lg-pill btn-danger"
                    title="解散影集（保留原图）"
                    onClick={() => void onDeleteAlbum(alb.id)}
                  >
                    <Trash2 size={13} /> 解散
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
