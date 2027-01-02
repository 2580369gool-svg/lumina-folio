import { Check, ChevronLeft, ChevronRight, FolderOpen, ImagePlus, ShieldAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import {
  luminaMediaBridge,
  type DeviceMediaEntry,
  type LuminaPermissionsStatus,
} from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import { guessExtension } from '../storage/library-repo';

interface DeviceAlbumPickerModalProps {
  open: boolean;
  singleSelectMode?: boolean;
  customTitle?: string;
  confirmLabel?: string;
  onClose: () => void;
  onImportEntries: (entries: DeviceMediaEntry[]) => Promise<void>;
  onFallbackSystemPicker: () => void;
  onPermissionPermanentlyDenied?: (scope: 'photos' | 'camera') => void;
}

const METADATA_PAGE_SIZE = 300;
const THUMB_BATCH_SIZE = 18;
const MAX_CONCURRENT_THUMB_BATCHES = 2;

export function DeviceAlbumPickerModal({
  open,
  singleSelectMode = false,
  customTitle,
  confirmLabel,
  onClose,
  onImportEntries,
  onFallbackSystemPicker,
  onPermissionPermanentlyDenied,
}: DeviceAlbumPickerModalProps) {
  const [perm, setPerm] = useState<LuminaPermissionsStatus | null>(null);
  const [buckets, setBuckets] = useState<string[]>([]);
  const [activeBucket, setActiveBucket] = useState<string>('');
  const [items, setItems] = useState<DeviceMediaEntry[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});
  const [selectedMap, setSelectedMap] = useState<Map<string, DeviceMediaEntry>>(new Map());
  const [loading, setLoading] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [previewHighResUrl, setPreviewHighResUrl] = useState<string | null>(null);

  const loadSeqRef = useRef(0);
  const nextOffsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const previewReqSeqRef = useRef(0);
  const previewSwipeRef = useRef<{ x: number; y: number } | null>(null);

  // Fast batched native thumbnail loader with Viewport IntersectionObserver prefetch
  const thumbMapRef = useRef<Record<string, string>>({});
  thumbMapRef.current = thumbMap;
  const itemLookupRef = useRef<Map<string, DeviceMediaEntry>>(new Map());
  const pendingThumbIdsRef = useRef<Set<string>>(new Set());
  const inFlightThumbIdsRef = useRef<Set<string>>(new Set());
  const activeThumbWorkersRef = useRef(0);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const observedElsRef = useRef<Map<string, HTMLElement>>(new Map());

  const previewEntry = previewIndex !== null ? items[previewIndex] ?? null : null;

  useBackHandler(open && previewIndex !== null, () => setPreviewIndex(null));
  useBackHandler(open && previewIndex === null, onClose);
  useScrollLock(open);

  const drainThumbQueue = useCallback(() => {
    const seq = loadSeqRef.current;
    while (
      activeThumbWorkersRef.current < MAX_CONCURRENT_THUMB_BATCHES &&
      pendingThumbIdsRef.current.size > 0
    ) {
      const batch: Array<{ id: string; contentUri: string }> = [];
      for (const id of Array.from(pendingThumbIdsRef.current)) {
        pendingThumbIdsRef.current.delete(id);
        if (thumbMapRef.current[id] || inFlightThumbIdsRef.current.has(id)) continue;
        const entry = itemLookupRef.current.get(id);
        if (!entry || !entry.contentUri) continue;
        inFlightThumbIdsRef.current.add(id);
        batch.push({ id: entry.id, contentUri: entry.contentUri });
        if (batch.length >= THUMB_BATCH_SIZE) break;
      }

      if (batch.length === 0) break;

      activeThumbWorkersRef.current += 1;
      void luminaMediaBridge
        .loadDeviceThumbnails(batch)
        .then((loaded) => {
          if (seq !== loadSeqRef.current) return;
          if (Object.keys(loaded).length > 0) {
            setThumbMap((prev) => ({ ...prev, ...loaded }));
          }
        })
        .finally(() => {
          for (const b of batch) {
            inFlightThumbIdsRef.current.delete(b.id);
          }
          activeThumbWorkersRef.current = Math.max(0, activeThumbWorkersRef.current - 1);
          if (seq === loadSeqRef.current && pendingThumbIdsRef.current.size > 0) {
            drainThumbQueue();
          }
        });
    }
  }, []);

  const enqueueThumbIds = useCallback(
    (ids: string[], immediate = false) => {
      let added = false;
      for (const id of ids) {
        if (!thumbMapRef.current[id] && !inFlightThumbIdsRef.current.has(id)) {
          pendingThumbIdsRef.current.add(id);
          added = true;
        }
      }
      if (!added) return;
      if (immediate) {
        if (flushTimerRef.current) {
          clearTimeout(flushTimerRef.current);
          flushTimerRef.current = null;
        }
        drainThumbQueue();
      } else if (!flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => {
          flushTimerRef.current = null;
          drainThumbQueue();
        }, 20);
      }
    },
    [drainThumbQueue]
  );

  // Set up IntersectionObserver with 650px prefetch margin for silky native-like scrolling
  useEffect(() => {
    if (!open || typeof IntersectionObserver === 'undefined') return;
    const rootEl = scrollBodyRef.current;
    const obs = new IntersectionObserver(
      (entries) => {
        const visibleIds: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.pickerItem;
          if (id) {
            visibleIds.push(id);
            obs.unobserve(entry.target);
            observedElsRef.current.delete(id);
          }
        }
        if (visibleIds.length > 0) {
          enqueueThumbIds(visibleIds, false);
        }
      },
      { root: rootEl, rootMargin: '650px 0px' }
    );
    observerRef.current = obs;
    for (const [id, el] of observedElsRef.current.entries()) {
      if (!thumbMapRef.current[id]) {
        obs.observe(el);
      }
    }
    return () => {
      obs.disconnect();
      observerRef.current = null;
    };
  }, [open, enqueueThumbIds]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, []);

  // On-demand high-res streaming preview for the currently opened device photo
  useEffect(() => {
    if (!open || !previewEntry) {
      setPreviewHighResUrl(null);
      return;
    }
    const seq = ++previewReqSeqRef.current;
    setPreviewHighResUrl(null);
    if (!luminaMediaBridge.isNativeAvailable()) return;

    const ext = guessExtension(previewEntry.displayName, previewEntry.mimeType || 'image/jpeg');
    void luminaMediaBridge
      .resolveUriForViewer(previewEntry.contentUri, `picker_${previewEntry.id}`, ext)
      .then((res) => {
        if (seq !== previewReqSeqRef.current) return;
        if (!res.missing && res.url) {
          setPreviewHighResUrl(res.url);
        }
      })
      .catch(() => undefined);

    return () => {
      void luminaMediaBridge.cleanupTempViewerCache();
    };
  }, [open, previewEntry?.id, previewEntry?.contentUri, previewEntry?.displayName, previewEntry?.mimeType]);

  const seedThumbsFromEntries = (entries: DeviceMediaEntry[]) => {
    const initial: Record<string, string> = {};
    for (const item of entries) {
      itemLookupRef.current.set(item.id, item);
      const readyUrl = item.thumbUrl || item.thumbnailDataUrl;
      if (readyUrl) {
        initial[item.id] = readyUrl;
      }
    }
    if (Object.keys(initial).length > 0) {
      setThumbMap((prev) => ({ ...prev, ...initial }));
    }
  };

  const loadPhotos = async (bucket = '') => {
    const seq = ++loadSeqRef.current;
    nextOffsetRef.current = 0;
    loadingMoreRef.current = false;
    pendingThumbIdsRef.current.clear();
    inFlightThumbIdsRef.current.clear();
    itemLookupRef.current.clear();
    observedElsRef.current.clear();
    setPreviewIndex(null);
    setLoading(true);
    setHasMore(false);
    setTotalCount(0);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
    try {
      const status = await luminaMediaBridge.getPermissionsStatus();
      if (seq !== loadSeqRef.current) return;
      setPerm(status);
      if (status.photos === 'denied' || !status.mediaLocation) {
        const req = await luminaMediaBridge.requestAppPermissions('photos');
        if (seq !== loadSeqRef.current) return;
        setPerm(req);
        if (req.photos === 'denied') {
          setItems([]);
          if (req.photosPermanentlyDenied) {
            onPermissionPermanentlyDenied?.('photos');
          }
          return;
        }
      }
      const res = await luminaMediaBridge.listDevicePhotos({
        limit: METADATA_PAGE_SIZE,
        offset: 0,
        bucketName: bucket,
        includeThumbnails: false,
      });
      if (seq !== loadSeqRef.current) return;
      seedThumbsFromEntries(res.items);
      setItems(res.items);
      nextOffsetRef.current = res.items.length;
      const resolvedTotal =
        typeof res.totalCount === 'number' && res.totalCount >= res.items.length
          ? res.totalCount
          : res.items.length;
      setTotalCount(resolvedTotal);
      const more =
        typeof res.hasMore === 'boolean'
          ? res.hasMore
          : res.items.length >= METADATA_PAGE_SIZE;
      setHasMore(more);
      if (res.buckets.length > 0) setBuckets(res.buckets);

      // Immediately warm first 24 visible thumbnails concurrently on 4 native threads
      const firstBatchIds = res.items
        .slice(0, 24)
        .filter((it) => !(it.thumbUrl || it.thumbnailDataUrl))
        .map((it) => it.id);
      if (firstBatchIds.length > 0) {
        enqueueThumbIds(firstBatchIds, true);
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const loadMorePhotos = async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    const seq = loadSeqRef.current;
    const offset = nextOffsetRef.current;
    loadingMoreRef.current = true;
    try {
      const res = await luminaMediaBridge.listDevicePhotos({
        limit: METADATA_PAGE_SIZE,
        offset,
        bucketName: activeBucket,
        includeThumbnails: false,
      });
      if (seq !== loadSeqRef.current) return;
      nextOffsetRef.current = offset + res.items.length;
      seedThumbsFromEntries(res.items);
      setItems((prev) => {
        if (res.items.length === 0) return prev;
        const seen = new Set(prev.map((x) => x.id));
        const fresh = res.items.filter((x) => !seen.has(x.id));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
      if (typeof res.totalCount === 'number' && res.totalCount > 0) {
        setTotalCount(res.totalCount);
      }
      const more =
        res.items.length > 0 &&
        (typeof res.hasMore === 'boolean' ? res.hasMore : res.items.length >= METADATA_PAGE_SIZE);
      setHasMore(more);
    } finally {
      if (seq === loadSeqRef.current) {
        loadingMoreRef.current = false;
      }
    }
  };

  const handleScrollBody = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 1400) {
      void loadMorePhotos();
    }
  };

  useEffect(() => {
    if (open) {
      setSelectedMap(new Map());
      setActiveBucket('');
      setPreviewIndex(null);
      void loadPhotos('');
    } else {
      setPreviewIndex(null);
      setPreviewHighResUrl(null);
    }
  }, [open]);

  if (!open) return null;

  const toggleSelect = (entry: DeviceMediaEntry) => {
    void triggerLightHaptic();
    setSelectedMap((prev) => {
      if (singleSelectMode) {
        if (prev.has(entry.id)) return new Map();
        return new Map([[entry.id, entry]]);
      }
      const next = new Map(prev);
      if (next.has(entry.id)) next.delete(entry.id);
      else next.set(entry.id, entry);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    const chosen = Array.from(selectedMap.values());
    if (chosen.length === 0) return;
    setPreviewIndex(null);
    onClose();
    await onImportEntries(chosen);
  };

  const goPreviewDelta = (delta: number) => {
    if (previewIndex === null) return;
    const nextIdx = previewIndex + delta;
    if (nextIdx >= 0 && nextIdx < items.length) {
      void triggerLightHaptic();
      setPreviewIndex(nextIdx);
      if (nextIdx >= items.length - 12 && hasMore) {
        void loadMorePhotos();
      }
    }
  };

  const totalDisplayCount = Math.max(items.length, totalCount);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card lg-sheet anim-modal"
        style={{ height: '84dvh', padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-title" style={{ flexShrink: 0 }}>
          <div className="row" style={{ gap: 6, minWidth: 0 }}>
            <FolderOpen size={17} color="var(--accent-gold)" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {customTitle ||
                `手机相册${totalDisplayCount > 0 ? ` · 共 ${totalDisplayCount} 张` : ''}`}
            </span>
          </div>
          <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {perm?.photos === 'limited' && (
          <div
            className="row-between lg-surface"
            style={{
              padding: '7px 10px',
              borderRadius: 12,
              marginBottom: 8,
              fontSize: '0.72rem',
              flexShrink: 0,
              gap: 6,
            }}
          >
            <span style={{ color: 'var(--text-secondary)', flex: 1 }}>
              当前仅允许访问部分照片，可重新选择或开启全部权限
            </span>
            <button
              type="button"
              className="lg-pill"
              style={{ padding: '3px 8px', fontSize: '0.68rem' }}
              onClick={async () => {
                const updated = await luminaMediaBridge.requestAppPermissions('photos');
                setPerm(updated);
                void loadPhotos(activeBucket);
              }}
            >
              重新选图
            </button>
            <button
              type="button"
              className="lg-pill lg-pill-gold"
              style={{ padding: '3px 8px', fontSize: '0.68rem' }}
              onClick={() => void luminaMediaBridge.openSystemPermissionSettings()}
            >
              全部允许
            </button>
          </div>
        )}

        {/* Bucket Filter Pills */}
        {buckets.length > 0 && (
          <div className="chip-row hide-scrollbar" style={{ marginBottom: 8, flexShrink: 0 }}>
            <button
              type="button"
              className={`lg-pill ${activeBucket === '' ? 'active' : ''}`}
              onClick={() => {
                setActiveBucket('');
                void loadPhotos('');
              }}
            >
              全部照片
            </button>
            {buckets.map((b) => (
              <button
                key={b}
                type="button"
                className={`lg-pill ${activeBucket === b ? 'active' : ''}`}
                onClick={() => {
                  setActiveBucket(b);
                  void loadPhotos(b);
                }}
              >
                {b}
              </button>
            ))}
          </div>
        )}

        <div
          ref={scrollBodyRef}
          className="modal-scroll-body hide-scrollbar"
          onScroll={handleScrollBody}
        >
          {perm?.photos === 'denied' ? (
            <div className="empty-state lg-surface">
              <ShieldAlert size={34} color="var(--accent-gold)" />
              <h2>需要相册读取权限</h2>
              <p>授权“允许访问所有照片”后，可直接从手机所有相册无损读取原图与实况照片。</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void luminaMediaBridge.openSystemPermissionSettings()}
                >
                  前往系统设置开启全部照片权限
                </button>
                <button
                  type="button"
                  className="lg-pill"
                  onClick={() => {
                    onClose();
                    onFallbackSystemPicker();
                  }}
                >
                  改用系统选图器
                </button>
              </div>
            </div>
          ) : loading ? (
            <div style={{ padding: '44px 0', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              正在读取相册...
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state lg-surface">
              <p>当前相册分组下暂无照片，也可使用系统文件选择器挑选。</p>
              <button
                type="button"
                className="lg-pill lg-pill-gold"
                onClick={() => {
                  onClose();
                  onFallbackSystemPicker();
                }}
              >
                调起系统选图器
              </button>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 6,
                paddingBottom: 10,
              }}
            >
              {items.map((entry, idx) => {
                const isSelected = selectedMap.has(entry.id);
                const thumbSrc = thumbMap[entry.id] || entry.thumbUrl || entry.thumbnailDataUrl;
                return (
                  <div
                    key={entry.id}
                    data-picker-item={entry.id}
                    ref={(node) => {
                      if (node && !thumbSrc) {
                        observedElsRef.current.set(entry.id, node);
                        observerRef.current?.observe(node);
                      } else if (!node) {
                        const prev = observedElsRef.current.get(entry.id);
                        if (prev) {
                          observerRef.current?.unobserve(prev);
                          observedElsRef.current.delete(entry.id);
                        }
                      }
                    }}
                    onClick={() => {
                      void triggerLightHaptic();
                      setPreviewIndex(idx);
                    }}
                    style={{
                      position: 'relative',
                      aspectRatio: '1',
                      borderRadius: 10,
                      overflow: 'hidden',
                      cursor: 'pointer',
                      border: isSelected
                        ? '2px solid #fbbf24'
                        : '0.5px solid rgba(255,255,255,0.14)',
                      background: 'rgba(148,163,184,0.12)',
                      contain: 'layout style paint',
                      contentVisibility: 'auto',
                      containIntrinsicSize: '104px 104px',
                    }}
                  >
                    {thumbSrc && (
                      <img
                        src={thumbSrc}
                        alt={entry.displayName}
                        loading={idx < 21 ? 'eager' : 'lazy'}
                        decoding="async"
                        draggable={false}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          pointerEvents: 'none',
                          display: 'block',
                        }}
                      />
                    )}
                    <button
                      type="button"
                      aria-label={isSelected ? `取消勾选 ${entry.displayName}` : `勾选 ${entry.displayName}`}
                      aria-pressed={isSelected}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(entry);
                      }}
                      style={{
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        width: 34,
                        height: 34,
                        padding: 0,
                        border: 'none',
                        background: 'transparent',
                        display: 'inline-flex',
                        alignItems: 'flex-start',
                        justifyContent: 'flex-end',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        style={{
                          marginTop: 5,
                          marginRight: 5,
                          width: 21,
                          height: 21,
                          borderRadius: '50%',
                          background: isSelected ? '#f59e0b' : 'rgba(0,0,0,0.52)',
                          border: '1.2px solid rgba(255,255,255,0.82)',
                          color: '#111',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </span>
                    </button>
                    <span
                      style={{
                        position: 'absolute',
                        left: 4,
                        bottom: 3,
                        fontSize: '0.56rem',
                        padding: '1px 5px',
                        borderRadius: 99,
                        background: 'rgba(0,0,0,0.58)',
                        color: '#f8fafc',
                        fontFamily: "'JetBrains Mono', monospace",
                        pointerEvents: 'none',
                      }}
                    >
                      {(entry.byteSize / (1024 * 1024)).toFixed(1)}M
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-sticky-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="lg-pill"
            style={{ fontSize: '0.73rem' }}
            onClick={() => {
              onClose();
              onFallbackSystemPicker();
            }}
          >
            系统文件选择
          </button>

          <button
            type="button"
            className="btn-primary"
            disabled={selectedMap.size === 0}
            onClick={() => void handleConfirmImport()}
          >
            <ImagePlus size={15} />
            <span>
              {confirmLabel || '轻量入馆'}
              {selectedMap.size > 0 && !singleSelectMode ? ` (${selectedMap.size} 张)` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Full-Screen High-Res Preview Lightbox inside Album Picker */}
      {previewEntry && previewIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="预览相册大图"
          className="picker-preview-overlay"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            background: 'rgba(4, 6, 11, 0.96)',
            display: 'flex',
            flexDirection: 'column',
            paddingTop: 'calc(var(--safe-top) + 8px)',
            paddingBottom: 'calc(var(--safe-bottom) + 12px)',
            paddingLeft: 12,
            paddingRight: 12,
            animation: 'fadeIn 0.18s ease both',
          }}
        >
          <div className="row-between" style={{ flexShrink: 0, marginBottom: 8 }}>
            <button
              type="button"
              className="lg-pill picker-preview-pill"
              onClick={() => setPreviewIndex(null)}
            >
              <ChevronLeft size={15} /> 返回列表
            </button>

            <span
              style={{
                fontSize: '0.74rem',
                color: '#e2e8f0',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              {previewIndex + 1} / {totalDisplayCount}
            </span>

            <button
              type="button"
              className={`lg-pill picker-preview-pill ${selectedMap.has(previewEntry.id) ? 'picker-preview-pill-gold' : ''}`}
              onClick={() => toggleSelect(previewEntry)}
            >
              <Check size={13} />
              <span>{selectedMap.has(previewEntry.id) ? '已选' : '选择'}</span>
            </button>
          </div>

          <div
            style={{
              flex: 1,
              minHeight: 0,
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              touchAction: 'none',
            }}
            onPointerDown={(e) => {
              previewSwipeRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              const st = previewSwipeRef.current;
              previewSwipeRef.current = null;
              if (!st) return;
              const dx = e.clientX - st.x;
              const dy = e.clientY - st.y;
              if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
                goPreviewDelta(dx < 0 ? 1 : -1);
              }
            }}
          >
            {previewIndex > 0 && (
              <button
                type="button"
                aria-label="上一张"
                className="lg-pill icon-btn picker-preview-pill"
                style={{ position: 'absolute', left: 4, zIndex: 2 }}
                onClick={() => goPreviewDelta(-1)}
              >
                <ChevronLeft size={18} />
              </button>
            )}

            <img
              src={
                previewHighResUrl ||
                thumbMap[previewEntry.id] ||
                previewEntry.thumbUrl ||
                previewEntry.thumbnailDataUrl ||
                ''
              }
              alt={previewEntry.displayName}
              draggable={false}
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                borderRadius: 12,
                pointerEvents: 'none',
              }}
            />

            {previewIndex < items.length - 1 && (
              <button
                type="button"
                aria-label="下一张"
                className="lg-pill icon-btn picker-preview-pill"
                style={{ position: 'absolute', right: 4, zIndex: 2 }}
                onClick={() => goPreviewDelta(1)}
              >
                <ChevronRight size={18} />
              </button>
            )}
          </div>

          <div
            className="row-between picker-preview-bar"
            style={{
              flexShrink: 0,
              marginTop: 8,
              padding: '8px 12px',
              borderRadius: 16,
              gap: 8,
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '0.74rem',
                  color: '#f8fafc',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {previewEntry.displayName}
              </div>
              <div
                style={{
                  fontSize: '0.67rem',
                  color: 'rgba(248, 250, 252, 0.62)',
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {previewEntry.width > 0 && previewEntry.height > 0
                  ? `${previewEntry.width}×${previewEntry.height} · `
                  : ''}
                {(previewEntry.byteSize / (1024 * 1024)).toFixed(2)} MB
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              style={{ padding: '7px 13px', fontSize: '0.76rem' }}
              disabled={selectedMap.size === 0}
              onClick={() => void handleConfirmImport()}
            >
              <ImagePlus size={14} />
              <span>
                {confirmLabel || '轻量入馆'}
                {selectedMap.size > 0 && !singleSelectMode ? ` (${selectedMap.size})` : ''}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
