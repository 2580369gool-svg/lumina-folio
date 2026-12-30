import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { triggerFlipSnapHaptic, triggerLightHaptic } from '../media/haptics';
import { sanitizeImportedTitle } from '../storage/library-repo';
import type { PhotoItem } from '../types/library';

interface AlbumCurateGridProps {
  albumName: string;
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  onReorder: (orderedPhotoIds: string[]) => void;
  onDone: () => void;
}

interface SortablePhotoCardProps {
  photo: PhotoItem;
  index: number;
  thumbUrl?: string;
}

function SortableCurateCard({ photo, index, thumbUrl }: SortablePhotoCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: photo.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const label = sanitizeImportedTitle(photo.backNote.title, photo.fileName) || photo.collectionNumber;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`curate-card ${isDragging ? 'is-dragging' : ''}`}
      {...attributes}
      {...listeners}
    >
      {thumbUrl ? (
        <img src={thumbUrl} alt={label} draggable={false} />
      ) : (
        <div className="curate-card-placeholder" />
      )}
      <span className="curate-index-badge">{String(index + 1).padStart(2, '0')}</span>
      <span className="curate-grip-badge" aria-hidden="true">
        <GripVertical size={12} />
      </span>
    </div>
  );
}

export function AlbumCurateGrid({
  albumName,
  photos,
  thumbUrls,
  onReorder,
  onDone,
}: AlbumCurateGridProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  // IMPORTANT: Use MouseSensor + TouchSensor (NEVER PointerSensor + TouchSensor together,
  // which double-fires on Android WebView touch and cancels drag).
  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 8 },
    })
  );

  const activeIndex = activeId ? photos.findIndex((p) => p.id === activeId) : -1;
  const activePhoto = activeIndex >= 0 ? photos[activeIndex] : null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
    void triggerLightHaptic();
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over || active.id === over.id) return;
    const oldIndex = photos.findIndex((p) => p.id === active.id);
    const newIndex = photos.findIndex((p) => p.id === over.id);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    const nextIds = arrayMove(
      photos.map((p) => p.id),
      oldIndex,
      newIndex
    );
    void triggerFlipSnapHaptic();
    onReorder(nextIds);
  };

  const overlayNode = (
    <DragOverlay
      zIndex={120}
      dropAnimation={{ duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }}
    >
      {activePhoto ? (
        <div className="curate-card curate-card-overlay">
          {thumbUrls[activePhoto.id] ? (
            <img src={thumbUrls[activePhoto.id]} alt="" draggable={false} />
          ) : (
            <div className="curate-card-placeholder" />
          )}
          <span className="curate-index-badge">
            {String(activeIndex + 1).padStart(2, '0')}
          </span>
        </div>
      ) : null}
    </DragOverlay>
  );

  return (
    <section className="curate-shell" aria-label={`编排专题影集 ${albumName} 顺序`}>
      <div className="curate-banner lg-surface">
        <div className="curate-banner-text">
          <strong>策展编排中</strong>
          <span>长按照片微震后拖动换位，松手自动保存</span>
        </div>
        <button
          type="button"
          className="lg-pill lg-pill-gold"
          style={{ padding: '5px 11px', fontSize: '0.73rem', flexShrink: 0 }}
          onClick={() => {
            void triggerLightHaptic();
            onDone();
          }}
        >
          <Check size={13} strokeWidth={2.6} /> 完成
        </button>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <SortableContext items={photos.map((p) => p.id)} strategy={rectSortingStrategy}>
          <div className="curate-grid">
            {photos.map((photo, idx) => (
              <SortableCurateCard
                key={photo.id}
                photo={photo}
                index={idx}
                thumbUrl={thumbUrls[photo.id]}
              />
            ))}
          </div>
        </SortableContext>

        {typeof document !== 'undefined' ? createPortal(overlayNode, document.body) : overlayNode}
      </DndContext>
    </section>
  );
}
