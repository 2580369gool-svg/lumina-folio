import {
  closestCenter,
  DndContext,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FolderPlus, GripVertical, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import { SpringModal } from '../motion/spring';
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
  onReorderAlbums?: (orderedAlbumIds: string[]) => Promise<void>;
  onSelectAlbum: (albumId: string) => void;
}

interface SortableAlbumRowProps {
  album: Album;
  count: number;
  draggable: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

function SortableAlbumRow({
  album,
  count,
  draggable,
  onSelect,
  onDelete,
}: SortableAlbumRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: album.id,
    disabled: !draggable,
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`row-between lg-surface album-sortable-row ${isDragging ? 'is-dragging' : ''}`}
    >
      {draggable && (
        <button
          type="button"
          className="album-drag-handle"
          aria-label={`拖动排序 ${album.name}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={16} />
        </button>
      )}
      <div style={{ cursor: 'pointer', flex: 1, minWidth: 0 }} onClick={onSelect}>
        <div
          style={{
            fontWeight: 600,
            fontSize: '0.9rem',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {album.name}
        </div>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
          {count} 幅作品{album.description ? ` · ${album.description}` : ''}
        </div>
      </div>
      <button
        type="button"
        className="lg-pill btn-danger"
        title="解散影集（保留原图）"
        onClick={onDelete}
      >
        <Trash2 size={13} /> 解散
      </button>
    </div>
  );
}

export function AlbumManagerModal({
  open,
  albums,
  photos,
  onClose,
  onCreateAlbum,
  onDeleteAlbum,
  onReorderAlbums,
  onSelectAlbum,
}: AlbumManagerModalProps) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  useBackHandler(open, onClose);
  useScrollLock(open);

  // Dedicated grip handle has touch-action: none, so instant MouseSensor + TouchSensor gives
  // immediate 1:1 dragging without competing with PointerSensor on Android WebView.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 0, tolerance: 4 } })
  );

  const handleCreate = async () => {
    if (!name.trim()) return;
    await onCreateAlbum(name.trim(), desc.trim());
    setName('');
    setDesc('');
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!onReorderAlbums) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = albums.findIndex((a) => a.id === active.id);
    const newIndex = albums.findIndex((a) => a.id === over.id);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    const nextIds = arrayMove(
      albums.map((a) => a.id),
      oldIndex,
      newIndex
    );
    void triggerFlipSnapHaptic();
    void onReorderAlbums(nextIds);
  };

  const canDrag = Boolean(onReorderAlbums && albums.length > 1);

  return (
    <SpringModal open={open} onClose={onClose} ariaLabel="专题影集策展管理">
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
        <button
          type="button"
          className="btn-primary"
          disabled={!name.trim()}
          onClick={() => void handleCreate()}
        >
          <FolderPlus size={16} /> 创建
        </button>
      </div>

      <span className="field-label">
        已有专题（{canDrag ? '按住左侧抓手上下拖动排序 · ' : ''}删除影集不删原图）
      </span>
      {albums.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>暂未建立专题影集。</p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => void triggerLightHaptic()}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={albums.map((a) => a.id)} strategy={verticalListSortingStrategy}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {albums.map((alb) => {
                const count = photos.filter((p) => p.albumIds.includes(alb.id)).length;
                return (
                  <SortableAlbumRow
                    key={alb.id}
                    album={alb}
                    count={count}
                    draggable={canDrag}
                    onSelect={() => {
                      onSelectAlbum(alb.id);
                      onClose();
                    }}
                    onDelete={() => void onDeleteAlbum(alb.id)}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </SpringModal>
  );
}
