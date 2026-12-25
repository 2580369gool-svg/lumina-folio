import { Check, FolderOpen, ImagePlus, ShieldAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import {
  luminaMediaBridge,
  type DeviceMediaEntry,
  type LuminaPermissionsStatus,
} from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';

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

const PAGE_SIZE = 60;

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
  const [selectedMap, setSelectedMap] = useState<Map<string, DeviceMediaEntry>>(new Map());
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadSeqRef = useRef(0);
  const nextOffsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(open, onClose);
  useScrollLock(open);

  const loadPhotos = async (bucket = '') => {
    const seq = ++loadSeqRef.current;
    nextOffsetRef.current = 0;
    loadingMoreRef.current = false;
    setLoading(true);
    setLoadingMore(false);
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
        limit: PAGE_SIZE,
        offset: 0,
        bucketName: bucket,
      });
      if (seq !== loadSeqRef.current) return;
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
          : res.items.length >= PAGE_SIZE;
      setHasMore(more);
      if (res.buckets.length > 0) setBuckets(res.buckets);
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
    setLoadingMore(true);
    try {
      const res = await luminaMediaBridge.listDevicePhotos({
        limit: PAGE_SIZE,
        offset,
        bucketName: activeBucket,
      });
      if (seq !== loadSeqRef.current) return;
      nextOffsetRef.current = offset + res.items.length;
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
        (typeof res.hasMore === 'boolean' ? res.hasMore : res.items.length >= PAGE_SIZE);
      setHasMore(more);
    } finally {
      if (seq === loadSeqRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const handleScrollBody = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      void loadMorePhotos();
    }
  };

  useEffect(() => {
    if (open) {
      setSelectedMap(new Map());
      setActiveBucket('');
      void loadPhotos('');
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
    onClose();
    await onImportEntries(chosen);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card lg-sheet anim-modal"
        style={{ height: '84dvh', padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-title" style={{ flexShrink: 0 }}>
          <div className="row">
            <FolderOpen size={17} color="var(--accent-gold)" />
            <span>{customTitle || '全相册原图引用入馆（零重复占用 · 保 GPS 与实况）'}</span>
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
              <p>授权“允许访问所有照片”与“位置信息”后，可直接从手机所有相册无损读取 100% 原图字节、GPS 足迹与 OPPO 实况视频流。</p>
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
              正在扫描手机相册原图...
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
              }}
            >
              {items.map((entry) => {
                const isSelected = selectedMap.has(entry.id);
                return (
                  <div
                    key={entry.id}
                    onClick={() => toggleSelect(entry)}
                    style={{
                      position: 'relative',
                      aspectRatio: '1',
                      borderRadius: 10,
                      overflow: 'hidden',
                      cursor: 'pointer',
                      border: isSelected
                        ? '2px solid #fbbf24'
                        : '0.5px solid rgba(255,255,255,0.16)',
                      background: 'rgba(0,0,0,0.28)',
                    }}
                  >
                    {entry.thumbnailDataUrl ? (
                      <img
                        src={entry.thumbnailDataUrl}
                        alt={entry.displayName}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          pointerEvents: 'none',
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.64rem',
                          padding: 4,
                          textAlign: 'center',
                        }}
                      >
                        {entry.displayName}
                      </div>
                    )}
                    <span
                      style={{
                        position: 'absolute',
                        top: 5,
                        right: 5,
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        background: isSelected ? '#f59e0b' : 'rgba(0,0,0,0.52)',
                        border: '1px solid rgba(255,255,255,0.75)',
                        color: '#111',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isSelected && <Check size={12} strokeWidth={3} />}
                    </span>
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
                      }}
                    >
                      {(entry.byteSize / (1024 * 1024)).toFixed(1)}M
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {!loading && items.length > 0 && (
            <div style={{ padding: '14px 0 8px', textAlign: 'center' }}>
              {hasMore ? (
                <button
                  type="button"
                  className="lg-pill"
                  disabled={loadingMore}
                  style={{ fontSize: '0.73rem', padding: '6px 14px' }}
                  onClick={() => void loadMorePhotos()}
                >
                  {loadingMore
                    ? '正在加载更多照片...'
                    : `加载更多（已显示 ${items.length}${totalCount > items.length ? ` / 共 ${totalCount}` : ''} 张）`}
                </button>
              ) : (
                <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                  已显示全部 {Math.max(items.length, totalCount)} 张照片
                </span>
              )}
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
    </div>
  );
}
