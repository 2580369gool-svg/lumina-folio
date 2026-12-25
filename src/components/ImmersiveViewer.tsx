import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronLeft,
  Edit3,
  FolderHeart,
  Frame,
  Info,
  Italic,
  Link2,
  Radio,
  Rotate3d,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { triggerFlipSnapHaptic, triggerLightHaptic, triggerLivePhotoHaptic } from '../media/haptics';
import type { ColorFamily, PhotoPaletteEntry } from '../media/palette-extractor';
import { luminaMediaBridge } from '../native/lumina-media';
import { useBackHandler } from '../state/back-stack';
import { useScrollLock } from '../state/scroll-lock';
import {
  computeFocalZoomPan,
  createInitialViewerState,
  isInColorOsEdgeGuard,
  isShowingBackFace,
  shouldCollapseHeroToCard,
  transitionViewerGesture,
  type HeroOriginRect,
  type ViewerGestureEvent,
} from '../state/viewer-gesture-machine';
import { getPhotoFocalLabel, getPhotoStorageMode, sanitizeImportedTitle } from '../storage/library-repo';
import type {
  Album,
  BackFontFamily,
  BackInkColor,
  BackSideNote,
  FramingMode,
  PhotoItem,
} from '../types/library';
import { AmbientBackdrop } from './AmbientBackdrop';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { PhotoCard3D } from './PhotoCard3D';
import { PhotoExifDetailSheet } from './PhotoExifDetailSheet';

interface ImmersiveViewerProps {
  photos: PhotoItem[];
  currentIndex: number;
  thumbUrls: Record<string, string>;
  albums: Album[];
  originRect?: HeroOriginRect | null;
  palettes?: Record<string, PhotoPaletteEntry>;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onLoadOriginalUrl: (photo: PhotoItem) => Promise<string>;
  onLoadLiveVideoUrl?: (photo: PhotoItem) => Promise<string>;
  onUpdateMeta: (
    photoId: string,
    patch: Partial<Pick<PhotoItem, 'rating' | 'isMasterpiece' | 'framingMode' | 'albumIds'>>
  ) => Promise<void>;
  onUpdateNote: (photoId: string, patch: Partial<BackSideNote>) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onOpenPhotoOnMap?: (photo: PhotoItem, pickMode: boolean) => void;
  onCopyColorHex?: (hex: string) => void;
  onExploreSimilarColor?: (family: ColorFamily) => void;
  onRelinkOriginal?: (photo: PhotoItem) => void;
  onLockAsLocalCopy?: (photo: PhotoItem) => Promise<boolean>;
}

export function ImmersiveViewer({
  photos,
  currentIndex,
  thumbUrls,
  albums,
  originRect,
  palettes,
  onChangeIndex,
  onClose,
  onLoadOriginalUrl,
  onLoadLiveVideoUrl,
  onUpdateMeta,
  onUpdateNote,
  onDeletePhoto,
  onOpenPhotoOnMap,
  onCopyColorHex,
  onExploreSimilarColor,
  onRelinkOriginal,
  onLockAsLocalCopy,
}: ImmersiveViewerProps) {
  const photo = photos[currentIndex];
  const prevPhoto = currentIndex > 0 ? photos[currentIndex - 1] : undefined;
  const nextPhoto = currentIndex < photos.length - 1 ? photos[currentIndex + 1] : undefined;

  const [gState, setGState] = useState(() => createInitialViewerState());
  const gStateRef = useRef(gState);
  gStateRef.current = gState;

  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [rawReady, setRawReady] = useState(false);
  const [liveVideoUrl, setLiveVideoUrl] = useState<string | null>(null);
  const [playingLive, setPlayingLive] = useState(false);
  const [liveMuted, setLiveMuted] = useState(false);

  const [editingBack, setEditingBack] = useState(false);
  const [exifOpen, setExifOpen] = useState(false);
  const [pickingFrames, setPickingFrames] = useState(false);
  const [pickingAlbums, setPickingAlbums] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [draftNote, setDraftNote] = useState<BackSideNote | null>(null);
  const hasValidOrigin = Boolean(originRect && originRect.width > 8 && originRect.height > 8);
  const [heroPhase, setHeroPhase] = useState<'opening' | 'idle' | 'closing'>(() =>
    hasValidOrigin ? 'opening' : 'idle'
  );
  const [backdropVisible, setBackdropVisible] = useState(() => !hasValidOrigin);
  const [chromeOpenReady, setChromeOpenReady] = useState(() => !hasValidOrigin);
  const [optimisticIndex, setOptimisticIndex] = useState<number | null>(null);
  const [missingDismissedId, setMissingDismissedId] = useState<string | null>(null);
  const [originalMissingNow, setOriginalMissingNow] = useState(false);

  // High-frequency 120Hz Direct-DOM Refs (0 React re-renders during drag/pinch/swipe!)
  const stageRef = useRef<HTMLDivElement | null>(null);
  const heroWrapRef = useRef<HTMLDivElement | null>(null);
  const carouselTrackRef = useRef<HTMLDivElement | null>(null);
  const slabRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const zoomLayerRef = useRef<HTMLDivElement | null>(null);

  const liveZoomRef = useRef({ scale: 1, panX: 0, panY: 0 });
  const live3dRef = useRef({ rotY: 0, rotX: 0 });
  const isGesturingRef = useRef(false);
  const activePhotoIdRef = useRef<string | undefined>(photo?.id);
  activePhotoIdRef.current = photo?.id;
  const pendingSwipeIndexRef = useRef<number | null>(null);
  const didTriggerLongPressLiveRef = useRef(false);
  const rawDecodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressLiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeHeroTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openHeroTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chromeRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reset3dZeroTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    lastX: number;
    lastTime: number;
    vx: number;
    moved: boolean;
    time: number;
  } | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchPrevRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);

  useScrollLock(true);

  const computeHeroTargetBox = (targetPhoto: PhotoItem | undefined) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth || 360 : 360;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 785 : 785;
    const stageRect = stageRef.current?.getBoundingClientRect();
    const availW = stageRect && stageRect.width > 40 ? Math.min(stageRect.width - 24, 480) : Math.min(vw - 28, 420);
    const availH = stageRect && stageRect.height > 40 ? Math.max(180, stageRect.height - 14) : Math.max(220, vh - 290);
    const rawW = targetPhoto?.width || 4;
    const rawH = targetPhoto?.height || 3;
    const scale = Math.min(availW / rawW, availH / rawH);
    const w = Math.max(40, Math.round(rawW * scale));
    const h = Math.max(40, Math.round(rawH * scale));
    const centerX = stageRect && stageRect.width > 40 ? stageRect.left + stageRect.width / 2 : vw / 2;
    const centerY = stageRect && stageRect.height > 40 ? stageRect.top + stageRect.height / 2 : vh / 2 - 18;
    return {
      left: Math.round(centerX - w / 2),
      top: Math.round(centerY - h / 2),
      width: w,
      height: h,
    };
  };

  const flushPendingSwipe = () => {
    if (swipeCommitTimerRef.current) {
      clearTimeout(swipeCommitTimerRef.current);
      swipeCommitTimerRef.current = null;
    }
    const pendingIdx = pendingSwipeIndexRef.current;
    if (pendingIdx !== null) {
      pendingSwipeIndexRef.current = null;
      if (carouselTrackRef.current) {
        carouselTrackRef.current.style.transition = 'none';
        carouselTrackRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
      onChangeIndex(pendingIdx);
    }
  };

  const triggerAnimatedClose = () => {
    if (heroPhase === 'closing') return;
    flushPendingSwipe();
    if (openHeroTimerRef.current) clearTimeout(openHeroTimerRef.current);
    if (chromeRevealTimerRef.current) clearTimeout(chromeRevealTimerRef.current);

    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 785;
    let cardEl: HTMLElement | null = null;
    if (photo) {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(photo.id)
          : photo.id.replace(/"/g, '');
      cardEl = document.querySelector(`[data-photo-card-id="${escaped}"]`) as HTMLElement | null;
    }
    const r = cardEl?.getBoundingClientRect();
    const rect = r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
    const canFlyBack = Boolean(shouldCollapseHeroToCard(rect, vw, vh) && rect);

    const slabRect = slabRef.current?.getBoundingClientRect();
    const startBox =
      slabRect && slabRect.width > 10 && slabRect.height > 10
        ? { left: slabRect.left, top: slabRect.top, width: slabRect.width, height: slabRect.height }
        : computeHeroTargetBox(photo);

    setHeroPhase('closing');
    setBackdropVisible(false);
    setChromeOpenReady(false);

    const wrap = heroWrapRef.current;
    if (!wrap) {
      onClose();
      return;
    }

    wrap.style.transition = 'none';
    wrap.style.transformOrigin = 'center center';
    wrap.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
    wrap.style.opacity = '1';
    void wrap.getBoundingClientRect();

    requestAnimationFrame(() => {
      if (!heroWrapRef.current) return;
      if (canFlyBack && rect) {
        const startCx = startBox.left + startBox.width / 2;
        const startCy = startBox.top + startBox.height / 2;
        const endCx = rect.left + rect.width / 2;
        const endCy = rect.top + rect.height / 2;
        const dx = endCx - startCx;
        const dy = endCy - startCy;
        const sx = Math.max(0.15, rect.width / Math.max(1, startBox.width));
        const sy = Math.max(0.15, rect.height / Math.max(1, startBox.height));
        const aspectMismatch = Math.abs(sx - sy) / Math.max(sx, sy) > 0.08;

        if (aspectMismatch) {
          // Cropped tile (e.g. 3:4 Spectrum Wall / 1:1 Contact Sheet): uniform scale + soft fade prevents distortion
          const uScale = Math.min(sx, sy);
          heroWrapRef.current.style.transition =
            'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease';
          heroWrapRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${uScale})`;
          heroWrapRef.current.style.opacity = '0';
          closeHeroTimerRef.current = setTimeout(() => onClose(), 245);
        } else {
          // Same-aspect card (Gallery Masonry): exact shared-element glide with inverse corner-radius compensation
          const frameEl = slabRef.current?.querySelector('.frame-borderless') as HTMLElement | null;
          if (frameEl) {
            const rx = Number((14 / sx).toFixed(2));
            const ry = Number((14 / sy).toFixed(2));
            frameEl.style.transition = 'none';
            frameEl.style.borderRadius = '14px';
            void frameEl.getBoundingClientRect();
            frameEl.style.transition = 'border-radius 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
            frameEl.style.borderRadius = `${rx}px / ${ry}px`;
          }
          heroWrapRef.current.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
          heroWrapRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
          heroWrapRef.current.style.opacity = '1';
          closeHeroTimerRef.current = setTimeout(() => onClose(), 265);
        }
      } else {
        heroWrapRef.current.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
        heroWrapRef.current.style.transform = 'translate3d(0, 0, 0) scale(0.88)';
        heroWrapRef.current.style.opacity = '0';
        closeHeroTimerRef.current = setTimeout(() => onClose(), 205);
      }
    });
  };

  useBackHandler(confirmDeleteOpen, () => setConfirmDeleteOpen(false));
  useBackHandler(!confirmDeleteOpen && exifOpen, () => setExifOpen(false));
  useBackHandler(!confirmDeleteOpen && !exifOpen && editingBack, () => setEditingBack(false));
  useBackHandler(
    !confirmDeleteOpen && !exifOpen && !editingBack && Boolean(photo),
    () => {
      if (gStateRef.current.mode === 'ZoomRaw') {
        resetZoomSmoothly();
      } else if (gStateRef.current.mode === 'Flip3D' || isShowingBackFace(gStateRef.current.rotationY)) {
        dispatch({ type: 'EXIT_3D_MODE' });
      } else {
        triggerAnimatedClose();
      }
    }
  );

  // Measure real center-stage box synchronously before first paint so PhotoCard3D never jumps in size
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setStageBox((prev) =>
          prev.w === el.clientWidth && prev.h === el.clientHeight
            ? prev
            : { w: el.clientWidth, h: el.clientHeight }
        );
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Single-Track Zero-Handoff FLIP Expand directly on real PhotoCard3D wrapper (0px handoff jump!)
  const didRunHeroOpenRef = useRef(false);
  useLayoutEffect(() => {
    if (didRunHeroOpenRef.current) return;
    const el = stageRef.current;
    // Wait one synchronous layout flush if stage has real dimensions not yet reflected in stageBox
    if (el && el.clientWidth > 0 && el.clientHeight > 0 && stageBox.w === 0) {
      return;
    }
    didRunHeroOpenRef.current = true;
    const wrap = heroWrapRef.current;
    if (!wrap || !originRect || originRect.width <= 8 || originRect.height <= 8) {
      setHeroPhase('idle');
      setBackdropVisible(true);
      setChromeOpenReady(true);
      return;
    }

    const slabRect = slabRef.current?.getBoundingClientRect();
    const targetBox =
      slabRect && slabRect.width > 10 && slabRect.height > 10
        ? { left: slabRect.left, top: slabRect.top, width: slabRect.width, height: slabRect.height }
        : computeHeroTargetBox(photo);
    const startCx = originRect.left + originRect.width / 2;
    const startCy = originRect.top + originRect.height / 2;
    const targetCx = targetBox.left + targetBox.width / 2;
    const targetCy = targetBox.top + targetBox.height / 2;
    const dx = startCx - targetCx;
    const dy = startCy - targetCy;
    const sx = Math.max(0.15, originRect.width / Math.max(1, targetBox.width));
    const sy = Math.max(0.15, originRect.height / Math.max(1, targetBox.height));
    const aspectMismatch = Math.abs(sx - sy) / Math.max(sx, sy) > 0.08;
    const frameEl = slabRef.current?.querySelector('.frame-borderless') as HTMLElement | null;

    wrap.style.transition = 'none';
    wrap.style.transformOrigin = 'center center';
    if (aspectMismatch) {
      const uScale = Math.min(sx, sy);
      wrap.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${uScale})`;
      wrap.style.opacity = '0.25';
    } else {
      wrap.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      wrap.style.opacity = '1';
      if (frameEl) {
        const rx = Number((14 / sx).toFixed(2));
        const ry = Number((14 / sy).toFixed(2));
        frameEl.style.transition = 'none';
        frameEl.style.borderRadius = `${rx}px / ${ry}px`;
      }
    }
    void wrap.getBoundingClientRect();

    const rafId = requestAnimationFrame(() => {
      setBackdropVisible(true);
      if (heroWrapRef.current) {
        heroWrapRef.current.style.transition = aspectMismatch
          ? 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease'
          : 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1)';
        heroWrapRef.current.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
        heroWrapRef.current.style.opacity = '1';
      }
      if (!aspectMismatch && frameEl) {
        frameEl.style.transition = 'border-radius 0.34s cubic-bezier(0.22, 1, 0.36, 1)';
        frameEl.style.borderRadius = '14px';
      }
      chromeRevealTimerRef.current = setTimeout(() => setChromeOpenReady(true), 100);
      openHeroTimerRef.current = setTimeout(() => {
        if (heroWrapRef.current) {
          heroWrapRef.current.style.transition = '';
          heroWrapRef.current.style.transform = '';
          heroWrapRef.current.style.opacity = '';
        }
        if (frameEl) {
          frameEl.style.transition = '';
          frameEl.style.borderRadius = '';
        }
        setHeroPhase('idle');
      }, 350);
    });
    return () => cancelAnimationFrame(rafId);
  }, [originRect, stageBox.w, stageBox.h]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (rawDecodeTimerRef.current) clearTimeout(rawDecodeTimerRef.current);
      if (longPressLiveTimerRef.current) clearTimeout(longPressLiveTimerRef.current);
      if (swipeCommitTimerRef.current) clearTimeout(swipeCommitTimerRef.current);
      if (closeHeroTimerRef.current) clearTimeout(closeHeroTimerRef.current);
      if (openHeroTimerRef.current) clearTimeout(openHeroTimerRef.current);
      if (chromeRevealTimerRef.current) clearTimeout(chromeRevealTimerRef.current);
      if (reset3dZeroTimerRef.current) clearTimeout(reset3dZeroTimerRef.current);
      void luminaMediaBridge.cleanupTempViewerCache();
    };
  }, []);

  // Pause Live Photo audio/video immediately when app goes to background or screen locks
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        setPlayingLive(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Revoke transient per-viewer blob URLs on replacement or unmount
  useEffect(() => {
    return () => {
      if (rawUrl && rawUrl.startsWith('blob:') && rawUrl !== thumbUrls[photo?.id ?? '']) {
        URL.revokeObjectURL(rawUrl);
      }
    };
  }, [rawUrl, photo?.id, thumbUrls]);

  useEffect(() => {
    return () => {
      if (liveVideoUrl && liveVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(liveVideoUrl);
      }
    };
  }, [liveVideoUrl]);

  // Reset per-photo state synchronously on photo switch so 3-slide carousel & 3D slab never flash!
  useLayoutEffect(() => {
    if (rawDecodeTimerRef.current) {
      clearTimeout(rawDecodeTimerRef.current);
      rawDecodeTimerRef.current = null;
    }
    if (swipeCommitTimerRef.current) {
      clearTimeout(swipeCommitTimerRef.current);
      swipeCommitTimerRef.current = null;
    }
    if (reset3dZeroTimerRef.current) {
      clearTimeout(reset3dZeroTimerRef.current);
      reset3dZeroTimerRef.current = null;
    }
    pendingSwipeIndexRef.current = null;
    setOptimisticIndex(null);
    if (carouselTrackRef.current) {
      carouselTrackRef.current.style.transition = 'none';
      carouselTrackRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (slabRef.current) {
      slabRef.current.style.transition = 'none';
      slabRef.current.style.transform = 'rotateY(0deg) rotateX(0deg)';
    }
    const next = transitionViewerGesture(gStateRef.current, { type: 'PHOTO_CHANGED' }).state;
    gStateRef.current = next;
    liveZoomRef.current = { scale: 1, panX: 0, panY: 0 };
    live3dRef.current = { rotY: 0, rotX: 0 };
    setGState(next);
    setRawUrl(null);
    setRawReady(false);
    setPlayingLive(false);
    setLiveVideoUrl(null);
    setConfirmDeleteOpen(false);
    setOriginalMissingNow(Boolean(photo?.originalMissing));
    void luminaMediaBridge.cleanupTempViewerCache();
  }, [photo?.id]);

  // Deferred 50MP High-Res Original Decode with strict photo-ID & mode race guard
  const scheduleDeferredRawDecode = () => {
    if (rawDecodeTimerRef.current) clearTimeout(rawDecodeTimerRef.current);
    const targetPhoto = photo;
    if (!targetPhoto) return;
    const expectedId = targetPhoto.id;
    rawDecodeTimerRef.current = setTimeout(() => {
      if (
        activePhotoIdRef.current !== expectedId ||
        gStateRef.current.mode !== 'ZoomRaw' ||
        isGesturingRef.current
      ) {
        return;
      }
      void onLoadOriginalUrl(targetPhoto).then((u) => {
        if (!u) {
          if (
            activePhotoIdRef.current === expectedId &&
            getPhotoStorageMode(targetPhoto) === 'uri_ref'
          ) {
            setOriginalMissingNow(true);
          }
          return;
        }
        if (activePhotoIdRef.current !== expectedId || gStateRef.current.mode !== 'ZoomRaw') {
          if (u.startsWith('blob:')) URL.revokeObjectURL(u);
          return;
        }
        setOriginalMissingNow(false);
        const preImg = new Image();
        preImg.src = u;
        const commit = () => {
          if (activePhotoIdRef.current !== expectedId || gStateRef.current.mode !== 'ZoomRaw') {
            if (u.startsWith('blob:')) URL.revokeObjectURL(u);
            return;
          }
          setRawUrl(u);
          setRawReady(true);
        };
        if (typeof preImg.decode === 'function') {
          preImg.decode().then(commit).catch(commit);
        } else {
          preImg.onload = commit;
          preImg.onerror = commit;
        }
      });
    }, 180);
  };

  if (!photo) return null;

  const applyZoomDom = (scale: number, panX: number, panY: number, animated: boolean) => {
    liveZoomRef.current = { scale, panX, panY };
    const el = zoomLayerRef.current;
    if (el) {
      el.style.transition = animated ? 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      el.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${scale})`;
    }
  };

  const apply3dDom = (rotY: number, rotX: number, animated: boolean) => {
    live3dRef.current = { rotY, rotX };
    const slab = slabRef.current;
    if (slab) {
      slab.style.transition = animated ? 'transform 0.46s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      slab.style.transform = `rotateY(${rotY}deg) rotateX(${rotX}deg)`;
    }
    const glare = glareRef.current;
    if (glare) {
      const tilt = Math.max(
        Math.abs(Math.sin((rotY * Math.PI) / 180)),
        Math.abs(Math.sin((rotX * Math.PI) / 180))
      );
      glare.style.opacity = String(Number((tilt * 0.24).toFixed(3)));
    }
  };

  const resetZoomSmoothly = () => {
    if (rawDecodeTimerRef.current) {
      clearTimeout(rawDecodeTimerRef.current);
      rawDecodeTimerRef.current = null;
    }
    const res = transitionViewerGesture(gStateRef.current, { type: 'PINCH_ZOOM', scale: 1 });
    gStateRef.current = res.state;
    liveZoomRef.current = { scale: 1, panX: 0, panY: 0 };
    setRawReady(false);
    setGState(res.state);
  };

  const dispatch = (event: ViewerGestureEvent) => {
    if (reset3dZeroTimerRef.current) {
      clearTimeout(reset3dZeroTimerRef.current);
      reset3dZeroTimerRef.current = null;
    }
    const prevRotY = gStateRef.current.rotationY;
    const res = transitionViewerGesture(gStateRef.current, event);
    gStateRef.current = res.state;
    liveZoomRef.current = {
      scale: res.state.zoomScale,
      panX: res.state.panX,
      panY: res.state.panY,
    };
    live3dRef.current = { rotY: res.state.rotationY, rotX: res.state.rotationX };
    setGState(res.state);

    // Ensure 3D flip & nearest-front exit always animate smoothly even right after photo mount
    if (
      event.type === 'QUICK_FLIP_180' ||
      event.type === 'EXIT_3D_MODE' ||
      event.type === 'TOGGLE_3D_MODE'
    ) {
      const targetRotY = res.state.rotationY;
      const needsAnim = Math.abs(targetRotY - prevRotY) > 0.5;
      apply3dDom(targetRotY, res.state.rotationX, needsAnim);

      // Silently normalize 360*k back to 0deg after shortest-path return animation finishes
      if (res.state.mode === 'Browse1X' && targetRotY !== 0) {
        const normalizeNow = () => {
          if (gStateRef.current.mode !== 'Browse1X') return;
          const zeroed = { ...gStateRef.current, rotationY: 0, baseRotationY: 0, rotationX: 0 };
          gStateRef.current = zeroed;
          apply3dDom(0, 0, false);
          setGState(zeroed);
        };
        if (needsAnim) {
          reset3dZeroTimerRef.current = setTimeout(normalizeNow, 480);
        } else {
          normalizeNow();
        }
      }
    }

    if (res.state.mode === 'ZoomRaw') {
      scheduleDeferredRawDecode();
    } else {
      setRawReady(false);
    }

    if (res.sideEffect === 'HAPTIC_FLIP_SNAP') {
      void triggerFlipSnapHaptic();
    } else if (res.sideEffect === 'NEXT_PHOTO' && currentIndex < photos.length - 1) {
      void triggerLightHaptic();
      onChangeIndex(currentIndex + 1);
    } else if (res.sideEffect === 'PREV_PHOTO' && currentIndex > 0) {
      void triggerLightHaptic();
      onChangeIndex(currentIndex - 1);
    }
  };

  const startLivePhotoPlayback = async () => {
    const hasLiveSource = Boolean(
      photo.liveVideoPath || (getPhotoStorageMode(photo) === 'uri_ref' && (photo.liveSourceUri || photo.sourceUri))
    );
    if (!photo.isLivePhoto || !hasLiveSource || !onLoadLiveVideoUrl) return;
    const expectedId = photo.id;
    void triggerLivePhotoHaptic();
    let url = liveVideoUrl;
    if (!url) {
      try {
        url = await onLoadLiveVideoUrl(photo);
        if (activePhotoIdRef.current !== expectedId) {
          if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
          return;
        }
        setLiveVideoUrl(url);
      } catch {
        return;
      }
    }
    if (url && activePhotoIdRef.current === expectedId) {
      setPlayingLive(true);
    }
  };

  const openBackEditor = () => {
    setDraftNote({
      ...photo.backNote,
      title: sanitizeImportedTitle(photo.backNote.title),
    });
    setEditingBack(true);
  };

  const saveBackEditor = async () => {
    if (!draftNote) return;
    await onUpdateNote(photo.id, draftNote);
    setEditingBack(false);
    if (!isShowingBackFace(gStateRef.current.rotationY)) {
      dispatch({ type: 'QUICK_FLIP_180' });
    }
  };

  const getTwoFingerMetrics = () => {
    const pts = Array.from(activeTouchesRef.current.values());
    if (pts.length < 2) return null;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const midX = (pts[0].x + pts[1].x) / 2;
    const midY = (pts[0].y + pts[1].y) / 2;
    return { dist, midX, midY };
  };

  const clearLongPressLive = () => {
    if (longPressLiveTimerRef.current) {
      clearTimeout(longPressLiveTimerRef.current);
      longPressLiveTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (heroPhase !== 'idle') return;
    // If a rapid swipe transition was mid-flight, commit it immediately so fast swipes never stutter or bounce back
    flushPendingSwipe();
    didTriggerLongPressLiveRef.current = false;
    const vw = window.innerWidth || 360;
    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activeTouchesRef.current.size >= 2) {
      clearLongPressLive();
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      isGesturingRef.current = true;
      if (carouselTrackRef.current) {
        carouselTrackRef.current.style.transition = 'none';
        carouselTrackRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
      const m = getTwoFingerMetrics();
      pinchPrevRef.current = m;
      pointerStartRef.current = null;

      // Immediately mount ZoomRaw DOM container if pinching on front face so frame 1 is 120Hz!
      if (!isShowingBackFace(gStateRef.current.rotationY) && gStateRef.current.mode !== 'ZoomRaw') {
        const nextSt = {
          ...gStateRef.current,
          mode: 'ZoomRaw' as const,
          zoomScale: Math.max(1.01, liveZoomRef.current.scale),
          rotationY: 0,
          rotationX: 0,
          baseRotationY: 0,
        };
        gStateRef.current = nextSt;
        setGState(nextSt);
      }
      return;
    }

    if (isInColorOsEdgeGuard(e.clientX, vw)) {
      pointerStartRef.current = null;
      return;
    }

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic test events
    }

    isGesturingRef.current = true;
    const now = Date.now();
    pointerStartRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastTime: now,
      vx: 0,
      moved: false,
      time: now,
    };

    // Long-press 265ms on front face in Browse1X or Flip3D plays Live Photo (cancelled immediately once dragged)
    if (
      photo.isLivePhoto &&
      (gStateRef.current.mode === 'Browse1X' || gStateRef.current.mode === 'Flip3D') &&
      !isShowingBackFace(gStateRef.current.rotationY)
    ) {
      clearLongPressLive();
      longPressLiveTimerRef.current = setTimeout(() => {
        longPressLiveTimerRef.current = null;
        if (pointerStartRef.current && !pointerStartRef.current.moved) {
          didTriggerLongPressLiveRef.current = true;
          void startLivePhotoPlayback();
        }
      }, 265);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // 1. 120Hz Direct-DOM 2-Finger Focal Pinch-Zoom
    if (activeTouchesRef.current.size >= 2) {
      clearLongPressLive();
      if (isShowingBackFace(gStateRef.current.rotationY)) return;
      const m = getTwoFingerMetrics();
      const prev = pinchPrevRef.current;
      if (m && prev && prev.dist > 4 && m.dist > 4) {
        const rect = stageRef.current?.getBoundingClientRect();
        const cx = rect ? rect.left + rect.width / 2 : (window.innerWidth || 360) / 2;
        const cy = rect ? rect.top + rect.height / 2 : (window.innerHeight || 785) / 2;
        const nextScale = liveZoomRef.current.scale * (m.dist / prev.dist);
        const computed = computeFocalZoomPan({
          prevScale: liveZoomRef.current.scale,
          nextScale,
          prevPanX: liveZoomRef.current.panX,
          prevPanY: liveZoomRef.current.panY,
          focalOffsetX: m.midX - cx,
          focalOffsetY: m.midY - cy,
          deltaMidX: m.midX - prev.midX,
          deltaMidY: m.midY - prev.midY,
          stageW: stageBox.w || 360,
          stageH: stageBox.h || 520,
        });
        applyZoomDom(computed.scale, computed.panX, computed.panY, false);
      }
      pinchPrevRef.current = m;
      return;
    }

    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    const now = Date.now();
    const dt = Math.max(1, now - start.lastTime);
    start.vx = 0.65 * ((e.clientX - start.lastX) / dt) + 0.35 * start.vx;
    start.lastX = e.clientX;
    start.lastTime = now;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 6) {
      start.moved = true;
      clearLongPressLive();
    }
    if (!start.moved) return;

    const cur = gStateRef.current;
    const onBackFace = isShowingBackFace(cur.baseRotationY);

    // 2. 120Hz Direct-DOM 3D Card Rotation (Front or Back face anywhere on card!)
    if (cur.mode === 'Flip3D' || onBackFace) {
      const rotY = cur.baseRotationY + dx * 0.86;
      const rotX = Math.max(-15, Math.min(15, -dy * 0.12));
      gStateRef.current = { ...cur, mode: 'Flip3D', rotationY: rotY, rotationX: rotX };
      apply3dDom(rotY, rotX, false);
      return;
    }

    // 3. 120Hz Direct-DOM Single-Finger Pan in ZoomRaw
    if (cur.mode === 'ZoomRaw') {
      const stepDx = e.clientX - start.x;
      const stepDy = e.clientY - start.y;
      start.x = e.clientX;
      start.y = e.clientY;
      const computed = computeFocalZoomPan({
        prevScale: liveZoomRef.current.scale,
        nextScale: liveZoomRef.current.scale,
        prevPanX: liveZoomRef.current.panX,
        prevPanY: liveZoomRef.current.panY,
        focalOffsetX: 0,
        focalOffsetY: 0,
        deltaMidX: stepDx,
        deltaMidY: stepDy,
        stageW: stageBox.w || 360,
        stageH: stageBox.h || 520,
      });
      applyZoomDom(computed.scale, computed.panX, computed.panY, false);
      return;
    }

    // 4. 120Hz Direct-DOM Native-Album 1:1 3-Slide Horizontal Carousel Track
    if (cur.mode === 'Browse1X' && carouselTrackRef.current) {
      const atFirstEdge = currentIndex === 0 && dx > 0;
      const atLastEdge = currentIndex === photos.length - 1 && dx < 0;
      const effectiveDx = atFirstEdge || atLastEdge ? dx * 0.28 : dx;
      carouselTrackRef.current.style.transition = 'none';
      carouselTrackRef.current.style.transform = `translate3d(${effectiveDx}px, 0, 0)`;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPressLive();
    const hadMultiTouch = activeTouchesRef.current.size >= 2;
    activeTouchesRef.current.delete(e.pointerId);

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Synthetic test events
    }

    // Review Focus #4: 2 -> 1 finger transition seamlessly re-anchors single-finger pan without jumping!
    if (hadMultiTouch && activeTouchesRef.current.size === 1) {
      pinchPrevRef.current = null;
      const [remId, remPt] = Array.from(activeTouchesRef.current.entries())[0];
      const now = Date.now();
      pointerStartRef.current = {
        id: remId,
        x: remPt.x,
        y: remPt.y,
        lastX: remPt.x,
        lastTime: now,
        vx: 0,
        moved: true,
        time: now,
      };
      return;
    }

    if (activeTouchesRef.current.size === 0) {
      pinchPrevRef.current = null;
      isGesturingRef.current = false;
    }

    // Commit pinch-zoom state when fingers lift
    if (gStateRef.current.mode === 'ZoomRaw' && hadMultiTouch) {
      const { scale, panX, panY } = liveZoomRef.current;
      if (scale <= 1.05) {
        resetZoomSmoothly();
      } else {
        const synced = { ...gStateRef.current, zoomScale: scale, panX, panY };
        gStateRef.current = synced;
        setGState(synced);
        scheduleDeferredRawDecode();
      }
      return;
    }

    const start = pointerStartRef.current;
    pointerStartRef.current = null;

    const wasLongPressLive = didTriggerLongPressLiveRef.current;
    didTriggerLongPressLiveRef.current = false;
    if (playingLive) {
      setPlayingLive(false);
    }
    if (wasLongPressLive) {
      return;
    }

    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const vw = window.innerWidth || 360;

    if (!start.moved) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
        const rect = stageRef.current?.getBoundingClientRect();
        const fx = rect ? e.clientX - (rect.left + rect.width / 2) : 0;
        const fy = rect ? e.clientY - (rect.top + rect.height / 2) : 0;
        dispatch({ type: 'DOUBLE_TAP_RESET', focalOffsetX: fx, focalOffsetY: fy });
      } else {
        singleTapTimerRef.current = setTimeout(() => {
          singleTapTimerRef.current = null;
          dispatch({ type: 'TAP_STAGE' });
        }, 210);
      }
      return;
    }

    const cur = gStateRef.current;
    if (cur.mode === 'ZoomRaw') {
      const { scale, panX, panY } = liveZoomRef.current;
      if (scale <= 1.05) {
        resetZoomSmoothly();
      } else {
        const synced = { ...cur, zoomScale: scale, panX, panY };
        gStateRef.current = synced;
        setGState(synced);
        scheduleDeferredRawDecode();
      }
      return;
    }

    if (cur.mode === 'Flip3D' || isShowingBackFace(cur.baseRotationY)) {
      const res = transitionViewerGesture(cur, { type: 'DRAG_3D_END', velocityX: start.vx });
      gStateRef.current = res.state;
      apply3dDom(res.state.rotationY, 0, true);
      setGState(res.state);
      if (res.sideEffect === 'HAPTIC_FLIP_SNAP') {
        void triggerFlipSnapHaptic();
      }
      return;
    }

    // Native-Album 3-Slide Carousel Snap / Bounce-back
    if (cur.mode === 'Browse1X') {
      const slideSpan = (stageBox.w || vw) + 16;
      const res = transitionViewerGesture(cur, {
        type: 'SWIPE_END',
        startX: start.x,
        deltaX: dx,
        viewportWidth: vw,
        velocityX: start.vx,
      });

      const track = carouselTrackRef.current;
      if (res.sideEffect === 'NEXT_PHOTO' && currentIndex < photos.length - 1) {
        const targetIdx = currentIndex + 1;
        void triggerLightHaptic();
        setOptimisticIndex(targetIdx);
        if (track && stageBox.w > 40) {
          pendingSwipeIndexRef.current = targetIdx;
          track.style.transition = 'transform 0.2s cubic-bezier(0.2, 0.9, 0.22, 1)';
          track.style.transform = `translate3d(${-slideSpan}px, 0, 0)`;
          swipeCommitTimerRef.current = setTimeout(() => {
            pendingSwipeIndexRef.current = null;
            onChangeIndex(targetIdx);
          }, 195);
        } else {
          onChangeIndex(targetIdx);
        }
      } else if (res.sideEffect === 'PREV_PHOTO' && currentIndex > 0) {
        const targetIdx = currentIndex - 1;
        void triggerLightHaptic();
        setOptimisticIndex(targetIdx);
        if (track && stageBox.w > 40) {
          pendingSwipeIndexRef.current = targetIdx;
          track.style.transition = 'transform 0.2s cubic-bezier(0.2, 0.9, 0.22, 1)';
          track.style.transform = `translate3d(${slideSpan}px, 0, 0)`;
          swipeCommitTimerRef.current = setTimeout(() => {
            pendingSwipeIndexRef.current = null;
            onChangeIndex(targetIdx);
          }, 195);
        } else {
          onChangeIndex(targetIdx);
        }
      } else if (track) {
        track.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
        track.style.transform = 'translate3d(0, 0, 0)';
      }
    }
  };

  const displayIdx =
    optimisticIndex !== null && photos[optimisticIndex] ? optimisticIndex : currentIndex;
  const displayPhoto = photos[displayIdx] ?? photo;

  const thumbUrl = thumbUrls[photo.id] || '';
  const displayFocalLabel = getPhotoFocalLabel(displayPhoto);
  const cleanTitle = sanitizeImportedTitle(displayPhoto.backNote.title);
  const cameraHeadline =
    cleanTitle ||
    [displayPhoto.exif.model, displayPhoto.exif.lensModel].filter(Boolean).join(' · ') ||
    displayPhoto.collectionNumber;
  const exifParts = [
    displayFocalLabel,
    displayPhoto.exif.fNumber ? `f/${displayPhoto.exif.fNumber}` : null,
    displayPhoto.exif.exposureTime,
    displayPhoto.exif.iso ? `ISO ${displayPhoto.exif.iso}` : null,
  ].filter(Boolean) as string[];

  const viewportW = typeof window !== 'undefined' ? window.innerWidth || 360 : 360;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight || 785 : 785;
  const cardMaxW =
    stageBox.w > 40 ? Math.min(stageBox.w - 24, 480) : Math.min(viewportW - 28, 420);
  const cardMaxH =
    stageBox.h > 40
      ? Math.max(180, stageBox.h - 14)
      : Math.max(220, viewportH - (gState.chromeVisible ? 290 : 70));
  const slideOffsetPx = (stageBox.w > 40 ? stageBox.w : viewportW) + 16;
  const onBack = isShowingBackFace(gState.rotationY);
  const chromeShown = gState.chromeVisible && chromeOpenReady && heroPhase !== 'closing';

  const renderAdjacentSlide = (adjPhoto: PhotoItem, offsetPx: number) => {
    const framingPad =
      adjPhoto.framingMode === 'museum'
        ? { w: 28, h: 40 }
        : adjPhoto.framingMode === 'polaroid'
          ? { w: 20, h: 48 }
          : adjPhoto.framingMode === 'crystal'
            ? { w: 20, h: 20 }
            : { w: 0, h: 0 };
    const rawW = adjPhoto.width || 4;
    const rawH = adjPhoto.height || 3;
    const availW = Math.max(80, cardMaxW - framingPad.w);
    const availH = Math.max(80, cardMaxH - framingPad.h);
    const scale = Math.min(availW / rawW, availH / rawH);
    const mediaW = Math.max(1, Math.round(rawW * scale));
    const mediaH = Math.max(1, Math.round(rawH * scale));
    const cardW = mediaW + framingPad.w;
    const cardH = mediaH + framingPad.h;
    const url = thumbUrls[adjPhoto.id];

    return (
      <div
        aria-hidden
        data-adjacent-slide={adjPhoto.id}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translate3d(${offsetPx}px, 0, 0)`,
          pointerEvents: 'none',
        }}
      >
        <div
          className={`frame-${adjPhoto.framingMode}`}
          style={{
            width: cardW,
            height: cardH,
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <div
            className="frame-inner-media"
            style={{
              width: mediaW,
              height: mediaH,
              position: 'relative',
              background: '#090b10',
            }}
          >
            {url && (
              <img
                src={url}
                alt=""
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  display: 'block',
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`viewer-root ${heroPhase === 'closing' ? 'is-closing' : ''}`}>
      <div
        aria-hidden
        className="viewer-backdrop-fade"
        style={{ opacity: backdropVisible ? 1 : 0 }}
      >
        <AmbientBackdrop local palette={displayPhoto.palette} intensity={1.08} />
      </div>

      {/* ==================== NON-OVERLAPPING TOP ZONE ==================== */}
      <div className={`viewer-top-zone ${chromeShown ? '' : 'is-hidden'}`}>
        <div className="viewer-topbar">
          <button type="button" className="lg-pill lg-surface" onClick={triggerAnimatedClose}>
            <ChevronLeft size={15} /> 返回
          </button>

          <div className="viewer-counter lg-surface">
            <strong>{displayPhoto.collectionNumber}</strong>
            <span>
              {displayIdx + 1} / {photos.length}
            </span>
          </div>

          <button
            type="button"
            className={`lg-pill lg-surface ${displayPhoto.isMasterpiece ? 'lg-pill-gold' : ''}`}
            onClick={() =>
              void onUpdateMeta(displayPhoto.id, { isMasterpiece: !displayPhoto.isMasterpiece })
            }
          >
            <Star size={13} fill={displayPhoto.isMasterpiece ? '#fde68a' : 'none'} color="#fde68a" />
            <span>{displayPhoto.isMasterpiece ? '代表作' : '设为代表作'}</span>
          </button>
        </div>

        {/* Out-of-Flow Top Floating Slot (Missing Notice / Zoom Hint) — Never Shifts Stage Height */}
        <div className="viewer-top-floating">
          {(displayPhoto.originalMissing || originalMissingNow) &&
            getPhotoStorageMode(displayPhoto) === 'uri_ref' &&
            missingDismissedId !== displayPhoto.id && (
              <div
                role="status"
                className="lg-surface"
                style={{
                  width: '100%',
                  padding: '7px 11px',
                  borderRadius: 14,
                  border: '0.6px solid rgba(251, 191, 36, 0.5)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: '0.71rem',
                }}
              >
                <div className="row" style={{ gap: 5, flex: 1, minWidth: 0 }}>
                  <AlertTriangle size={13} color="#fbbf24" style={{ flexShrink: 0 }} />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    系统原图已移动或删除（当前为馆藏缩略图）
                  </span>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  {onRelinkOriginal && (
                    <button
                      type="button"
                      className="lg-pill lg-pill-gold"
                      style={{ padding: '3px 8px', fontSize: '0.67rem' }}
                      onClick={() => onRelinkOriginal(displayPhoto)}
                    >
                      <Link2 size={10} /> 重新关联原图
                    </button>
                  )}
                  <button
                    type="button"
                    className="lg-pill btn-danger"
                    style={{ padding: '3px 8px', fontSize: '0.67rem' }}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    移出馆藏
                  </button>
                  <button
                    type="button"
                    aria-label="仅保留缩略图"
                    className="lg-pill"
                    style={{ padding: '3px 6px', fontSize: '0.67rem' }}
                    onClick={() => setMissingDismissedId(displayPhoto.id)}
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            )}

          {gState.mode === 'ZoomRaw' && (
            <div className="mode-hint lg-surface">
              <ZoomIn size={13} color="#7dd3fc" />
              <span>
                {rawReady ? '100% 原图已就绪' : '高清焦点缩放'} ({gState.zoomScale.toFixed(1)}x) · 双击复位
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ==================== DEDICATED 120HZ STAGE (SINGLE-TRACK FLIP + 3-SLIDE TRACK + FOCAL ZOOM) ==================== */}
      <div
        ref={stageRef}
        className={`viewer-center-stage ${heroPhase !== 'idle' ? 'is-hero-animating' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => {
          if (onBack) return;
          const delta = e.deltaY < 0 ? 0.35 : -0.35;
          const next = Math.max(1, Math.min(5, liveZoomRef.current.scale + delta));
          dispatch({ type: 'PINCH_ZOOM', scale: next });
        }}
      >
        <div
          ref={heroWrapRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            pointerEvents: heroPhase === 'idle' ? 'auto' : 'none',
            willChange: heroPhase !== 'idle' ? 'transform' : 'auto',
          }}
        >
          {gState.mode === 'ZoomRaw' ? (
            <div
              ref={zoomLayerRef}
              style={{
                position: 'relative',
                maxWidth: '100%',
                maxHeight: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `translate3d(${gState.panX}px, ${gState.panY}px, 0) scale(${gState.zoomScale})`,
                willChange: 'transform',
              }}
            >
              <img
                src={thumbUrl}
                alt={cleanTitle || photo.collectionNumber}
                draggable={false}
                style={{
                  maxWidth: cardMaxW,
                  maxHeight: cardMaxH,
                  objectFit: 'contain',
                  display: 'block',
                  pointerEvents: 'none',
                }}
              />
              {rawReady && rawUrl && (
                <img
                  src={rawUrl}
                  alt=""
                  draggable={false}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    pointerEvents: 'none',
                    animation: 'fadeIn 0.2s ease both',
                  }}
                />
              )}
            </div>
          ) : (
            <div
              ref={carouselTrackRef}
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                willChange: 'transform',
              }}
            >
              {/* Adjacent Previous Slide for 1:1 Native-Album Swipe (Hidden during Hero Open/Close) */}
              {heroPhase === 'idle' && prevPhoto && gState.mode === 'Browse1X' && !onBack &&
                renderAdjacentSlide(prevPhoto, -slideOffsetPx)}

              {/* Active Center 3D Dual-Sided Photo Slab */}
              <PhotoCard3D
                photo={photo}
                displayUrl={thumbUrl}
                rotationY={gState.rotationY}
                rotationX={gState.rotationX}
                maxWidthPx={cardMaxW}
                maxHeightPx={cardMaxH}
                slabRef={slabRef}
                glareRef={glareRef}
                liveVideoUrl={liveVideoUrl}
                playingLive={playingLive}
                liveMuted={liveMuted}
                onLiveEnded={() => setPlayingLive(false)}
                onEditBackNote={openBackEditor}
                paletteEntry={palettes?.[photo.id]}
                onCopyColorHex={onCopyColorHex}
                onExploreSimilarColor={
                  onExploreSimilarColor
                    ? (family) => {
                        onClose();
                        onExploreSimilarColor(family);
                      }
                    : undefined
                }
              />

              {/* Adjacent Next Slide for 1:1 Native-Album Swipe (Hidden during Hero Open/Close) */}
              {heroPhase === 'idle' && nextPhoto && gState.mode === 'Browse1X' && !onBack &&
                renderAdjacentSlide(nextPhoto, slideOffsetPx)}
            </div>
          )}
        </div>
      </div>

      {/* ==================== NON-OVERLAPPING COMPACT BOTTOM ZONE ==================== */}
      <div className={`viewer-bottom-zone ${chromeShown ? '' : 'is-hidden'}`}>
        {pickingFrames && (
          <div className="row lg-surface" style={{ padding: '6px 8px', borderRadius: 16, justifyContent: 'center' }}>
            {(
              [
                ['borderless', '无界流光'],
                ['crystal', '液态晶砖'],
                ['museum', '美术馆白框'],
                ['polaroid', '暗房胶片纸'],
              ] as Array<[FramingMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={`lg-pill ${photo.framingMode === m ? 'active' : ''}`}
                style={{ padding: '5px 9px', fontSize: '0.72rem' }}
                onClick={() => void onUpdateMeta(photo.id, { framingMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {pickingAlbums && (
          <div className="row lg-surface" style={{ padding: '7px 10px', borderRadius: 16 }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>影集：</span>
            {albums.length === 0 ? (
              <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                请在首页“专题影集”新建影集
              </span>
            ) : (
              albums.map((alb) => {
                const active = photo.albumIds.includes(alb.id);
                return (
                  <button
                    key={alb.id}
                    type="button"
                    className={`lg-pill ${active ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                    onClick={() => {
                      const nextIds = active
                        ? photo.albumIds.filter((id) => id !== alb.id)
                        : [...photo.albumIds, alb.id];
                      void onUpdateMeta(photo.id, { albumIds: nextIds });
                    }}
                  >
                    {alb.name}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Compact 2-Line Museum EXIF Plaque + Expandable Detail Trigger */}
        {gState.mode !== 'ZoomRaw' && (
          <div className="exif-plaque-compact lg-surface">
            <div className="plaque-row-1">
              <div className="plaque-cam">{cameraHeadline}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <div className="palette-dots" title="作品提取主色卡">
                  {displayPhoto.palette.map((hex, i) => (
                    <i key={`${hex}-${i}`} style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <div className="rating-stars" aria-label="作品星级">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={n <= displayPhoto.rating ? 'on' : ''}
                      onClick={() => void onUpdateMeta(displayPhoto.id, { rating: n })}
                    >
                      <Star size={12} fill={n <= displayPhoto.rating ? '#fde68a' : 'none'} />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="展开详细参数"
                  className="lg-pill"
                  style={{ padding: '2px 7px', fontSize: '0.67rem' }}
                  onClick={() => setExifOpen(true)}
                >
                  <Info size={11} /> 详情
                </button>
              </div>
            </div>

            <div className="plaque-row-2" onClick={() => setExifOpen(true)} style={{ cursor: 'pointer' }}>
              <div className="plaque-exif-parts">
                {exifParts.length > 0 ? (
                  exifParts.map((part, idx) => (
                    <span key={`${part}-${idx}`} className="plaque-exif-token">
                      {idx > 0 ? `· ${part}` : part}
                    </span>
                  ))
                ) : (
                  <span className="plaque-exif-token">RAW ORIGINAL</span>
                )}
              </div>

              {displayPhoto.isLivePhoto && !onBack && (
                <div
                  className="plaque-live-controls"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className={`lg-pill plaque-live-btn ${playingLive ? 'lg-pill-gold' : ''}`}
                    onClick={() => {
                      if (playingLive) setPlayingLive(false);
                      else void startLivePhotoPlayback();
                    }}
                  >
                    <Radio size={11} color="#f59e0b" />
                    <span>{playingLive ? '播放中' : '实况'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={liveMuted ? '开启实况声音' : '实况静音'}
                    className="lg-pill plaque-live-mute-btn"
                    onClick={() => setLiveMuted((m) => !m)}
                  >
                    {liveMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2-Row Non-Clipped Studio Control Deck */}
        <div className="viewer-controls-card lg-surface">
          <div className="vc-row-primary">
            <div className="mode-toggle">
              <button
                type="button"
                className={`lg-pill ${gState.mode === 'Browse1X' && !onBack ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'EXIT_3D_MODE' })}
              >
                浏览切图
              </button>
              <button
                type="button"
                className={`lg-pill ${gState.mode === 'Flip3D' || onBack ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'TOGGLE_3D_MODE' })}
              >
                <Rotate3d size={12} /> 3D 把玩
              </button>
            </div>

            <button
              type="button"
              className="lg-pill lg-pill-gold"
              style={{ padding: '6px 10px', fontSize: '0.74rem' }}
              onClick={() => dispatch({ type: 'QUICK_FLIP_180' })}
            >
              ↻ 翻面
            </button>

            <button
              type="button"
              className="lg-pill"
              style={{ padding: '6px 9px', fontSize: '0.73rem' }}
              onClick={openBackEditor}
            >
              <Edit3 size={12} /> 背面文字
            </button>
          </div>

          <div className="vc-row-tools">
            <button
              type="button"
              className={`lg-pill ${pickingFrames ? 'active' : ''}`}
              onClick={() => {
                setPickingFrames((v) => !v);
                setPickingAlbums(false);
              }}
            >
              <Frame size={12} /> 装裱
            </button>

            <button
              type="button"
              className={`lg-pill ${pickingAlbums ? 'active' : ''}`}
              onClick={() => {
                setPickingAlbums((v) => !v);
                setPickingFrames(false);
              }}
            >
              <FolderHeart size={12} /> 影集
            </button>

            <button
              type="button"
              className="lg-pill btn-danger"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 size={12} /> 移除
            </button>
          </div>
        </div>
      </div>

      {/* ==================== DETAILED EXIF DIAGNOSTIC SHEET ==================== */}
      <PhotoExifDetailSheet
        open={exifOpen}
        photo={photo}
        onClose={() => setExifOpen(false)}
        onLockAsLocalCopy={onLockAsLocalCopy}
        onLocateOnMap={
          onOpenPhotoOnMap
            ? (target, pickMode) => {
                onClose();
                onOpenPhotoOnMap(target, pickMode);
              }
            : undefined
        }
      />

      {/* ==================== SECONDARY DELETE CONFIRMATION MODAL ==================== */}
      <DeleteConfirmModal
        open={confirmDeleteOpen}
        photo={photo}
        thumbUrl={thumbUrl}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          setConfirmDeleteOpen(false);
          await onDeletePhoto(photo.id);
          if (photos.length <= 1) onClose();
          else if (currentIndex >= photos.length - 1) onChangeIndex(currentIndex - 1);
        }}
      />

      {/* ==================== 3D BACKSIDE TYPOGRAPHY STUDIO SHEET ==================== */}
      {editingBack && draftNote && (
        <div className="sheet-overlay" onClick={() => setEditingBack(false)}>
          <div className="sheet-panel lg-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-title">
              <span>定制 3D 相纸背面手记与排版</span>
              <button type="button" aria-label="关闭" className="lg-pill icon-btn" onClick={() => setEditingBack(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="row">
              <input
                type="text"
                className="glass-input"
                style={{ flex: 1.2 }}
                placeholder="作品标题（选填）"
                value={draftNote.title}
                onChange={(e) => setDraftNote({ ...draftNote, title: e.target.value })}
              />
              <input
                type="text"
                className="glass-input"
                style={{ flex: 0.8 }}
                placeholder="拍摄地点"
                value={draftNote.locationText}
                onChange={(e) => setDraftNote({ ...draftNote, locationText: e.target.value })}
              />
            </div>

            <span className="field-label">按下快门时的感受 / 故事</span>
            <textarea
              rows={3}
              className="glass-textarea"
              placeholder="写下当时的光线、温度或心情..."
              value={draftNote.content}
              onChange={(e) => setDraftNote({ ...draftNote, content: e.target.value })}
            />

            <span className="field-label">字体风格</span>
            <div className="row">
              {(
                [
                  ['serif-cn', '人文宋刻'],
                  ['handwriting', '手写行楷'],
                  ['sans-modern', '现代无衬线'],
                  ['mono-typewriter', '复古打字机'],
                ] as Array<[BackFontFamily, string]>
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  className={`lg-pill ${draftNote.fontFamily === f ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, fontFamily: f })}
                >
                  {label}
                </button>
              ))}
            </div>

            <span className="field-label">字号 · 字重 · 对齐</span>
            <div className="row-between">
              <div className="row">
                {(
                  [
                    ['sm', '精致'],
                    ['md', '标准'],
                    ['lg', '醒目'],
                  ] as const
                ).map(([sz, label]) => (
                  <button
                    key={sz}
                    type="button"
                    className={`lg-pill ${draftNote.fontSize === sz ? 'active' : ''}`}
                    onClick={() => setDraftNote({ ...draftNote, fontSize: sz })}
                  >
                    {label}
                  </button>
                ))}

                <button
                  type="button"
                  className={`lg-pill ${draftNote.bold ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, bold: !draftNote.bold })}
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  className={`lg-pill ${draftNote.italic ? 'active' : ''}`}
                  onClick={() => setDraftNote({ ...draftNote, italic: !draftNote.italic })}
                >
                  <Italic size={14} />
                </button>
              </div>

              <div className="row">
                {(
                  [
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                  ] as const
                ).map(([al, Icon]) => (
                  <button
                    key={al}
                    type="button"
                    className={`lg-pill ${draftNote.textAlign === al ? 'active' : ''}`}
                    onClick={() => setDraftNote({ ...draftNote, textAlign: al })}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>

            <span className="field-label">墨水色彩 & 暗房馆藏邮戳</span>
            <div className="row-between">
              <div className="row">
                {(
                  [
                    ['#FDE68A', '#FDE68A', '香槟金'],
                    ['#F8FAFC', '#F8FAFC', '纯净银白'],
                    ['#FDBA74', '#FDBA74', '胶片暖珀'],
                    ['#BAE6FD', '#BAE6FD', '冰川青'],
                    ['ambient', photo.palette[0], '照片同色'],
                  ] as Array<[BackInkColor, string, string]>
                ).map(([val, swatch, title]) => (
                  <button
                    key={val}
                    type="button"
                    title={title}
                    className={`ink-dot ${draftNote.inkColor === val ? 'active' : ''}`}
                    style={{ backgroundColor: swatch }}
                    onClick={() => setDraftNote({ ...draftNote, inkColor: val })}
                  />
                ))}
              </div>

              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={draftNote.showPostmark}
                  onChange={(e) => setDraftNote({ ...draftNote, showPostmark: e.target.checked })}
                />
                <span>器材日期邮戳</span>
              </label>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="lg-pill" onClick={() => setEditingBack(false)}>
                取消
              </button>
              <button type="button" className="btn-primary" onClick={() => void saveBackEditor()}>
                保存并查看背面
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
