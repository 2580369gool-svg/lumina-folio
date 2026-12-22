import L from 'leaflet';
import { Compass, Globe, MapPin, PlusCircle, WifiOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { getEffectivePhotoCoordinates, sanitizeImportedTitle } from '../storage/library-repo';
import type { ManualLocation, PhotoItem } from '../types/library';

export interface FootprintCluster {
  key: string;
  latitude: number;
  longitude: number;
  photos: PhotoItem[];
}

const KRASOVSKY_A = 6378245.0;
const KRASOVSKY_EE = 0.00669342162296594323;

function isOutOfChinaMainland(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLatOffset(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLngOffset(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  if (isOutOfChinaMainland(lat, lng)) return { lat, lng };
  let dLat = transformLatOffset(lng - 105.0, lat - 35.0);
  let dLng = transformLngOffset(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - KRASOVSKY_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((KRASOVSKY_A * (1 - KRASOVSKY_EE)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180.0) / ((KRASOVSKY_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

export function gcj02ToWgs84(lat: number, lng: number): { lat: number; lng: number } {
  if (isOutOfChinaMainland(lat, lng)) return { lat, lng };
  const shifted = wgs84ToGcj02(lat, lng);
  return {
    lat: lat * 2 - shifted.lat,
    lng: lng * 2 - shifted.lng,
  };
}

export function clusterFootprintPhotos(
  photos: PhotoItem[],
  precisionDeg = 0.015
): FootprintCluster[] {
  const buckets = new Map<string, { latSum: number; lngSum: number; photos: PhotoItem[] }>();
  const step = Math.max(0.0005, precisionDeg);

  for (const photo of photos) {
    const coords = getEffectivePhotoCoordinates(photo);
    if (!coords) continue;
    const gLat = Math.round(coords.latitude / step);
    const gLng = Math.round(coords.longitude / step);
    const key = `${gLat}:${gLng}`;
    const entry = buckets.get(key) ?? { latSum: 0, lngSum: 0, photos: [] };
    entry.latSum += coords.latitude;
    entry.lngSum += coords.longitude;
    entry.photos.push(photo);
    buckets.set(key, entry);
  }

  return Array.from(buckets.entries()).map(([key, val]) => ({
    key,
    latitude: Number((val.latSum / val.photos.length).toFixed(6)),
    longitude: Number((val.lngSum / val.photos.length).toFixed(6)),
    photos: val.photos,
  }));
}

type TileSourceMode = 'autonavi' | 'carto' | 'offline';

const QUICK_CITIES: Array<{ name: string; lat: number; lng: number }> = [
  { name: '北京', lat: 39.9042, lng: 116.4074 },
  { name: '上海', lat: 31.2304, lng: 121.4737 },
  { name: '广州', lat: 23.1291, lng: 113.2644 },
  { name: '深圳', lat: 22.5431, lng: 114.0579 },
  { name: '成都', lat: 30.6586, lng: 104.0648 },
  { name: '杭州', lat: 30.2741, lng: 120.1551 },
  { name: '重庆', lat: 29.563, lng: 106.5516 },
  { name: '西安', lat: 34.3416, lng: 108.9398 },
];

interface FootprintMapViewProps {
  photos: PhotoItem[];
  thumbUrls: Record<string, string>;
  effectiveTheme: 'dark' | 'light';
  forceOfflineFallback?: boolean;
  focusPhoto?: PhotoItem | null;
  pickingForPhoto?: PhotoItem | null;
  onStartPickingForPhoto?: (photo: PhotoItem) => void;
  onCancelPicking: () => void;
  onAssignManualLocation: (photoId: string, loc: ManualLocation) => Promise<void>;
  onSelectPhoto: (photo: PhotoItem) => void;
}

export function FootprintMapView({
  photos,
  thumbUrls,
  effectiveTheme,
  forceOfflineFallback = false,
  focusPhoto,
  pickingForPhoto,
  onStartPickingForPhoto,
  onCancelPicking,
  onAssignManualLocation,
  onSelectPhoto,
}: FootprintMapViewProps) {
  const initialOffline =
    forceOfflineFallback || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const [tileMode, setTileMode] = useState<TileSourceMode>(initialOffline ? 'offline' : 'autonavi');
  const [activeClusterKey, setActiveClusterKey] = useState<string | null>(null);
  const [showUnlocatedDrawer, setShowUnlocatedDrawer] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const tileModeRef = useRef<TileSourceMode>(tileMode);
  tileModeRef.current = tileMode;
  const assignRef = useRef(onAssignManualLocation);
  assignRef.current = onAssignManualLocation;

  const pickingRef = useRef(pickingForPhoto);
  pickingRef.current = pickingForPhoto;

  const toDisplayLatLng = (lat: number, lng: number, mode: TileSourceMode): [number, number] => {
    if (mode === 'autonavi') {
      const g = wgs84ToGcj02(lat, lng);
      return [g.lat, g.lng];
    }
    return [lat, lng];
  };
  const clusters = useMemo(() => clusterFootprintPhotos(photos, 0.015), [photos]);
  const locatedCount = useMemo(
    () => photos.filter((p) => Boolean(getEffectivePhotoCoordinates(p))).length,
    [photos]
  );
  const unlocatedPhotos = useMemo(
    () => photos.filter((p) => !getEffectivePhotoCoordinates(p)),
    [photos]
  );

  const activeCluster = useMemo(
    () => clusters.find((c) => c.key === activeClusterKey) ?? null,
    [clusters, activeClusterKey]
  );

  // Initialize & Sync Online Leaflet Street Map when not in offline vector mode
  useEffect(() => {
    if (tileMode === 'offline') {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        tileLayerRef.current = null;
        markersLayerRef.current = null;
      }
      return;
    }

    const container = mapContainerRef.current;
    if (!container) return;

    if (!leafletMapRef.current) {
      const firstCoord =
        (focusPhoto && getEffectivePhotoCoordinates(focusPhoto)) ||
        (clusters[0] ? { latitude: clusters[0].latitude, longitude: clusters[0].longitude } : null);
      const [centerLat, centerLng] = toDisplayLatLng(
        firstCoord?.latitude ?? 34.5,
        firstCoord?.longitude ?? 108.9,
        tileMode
      );
      const initZoom = firstCoord ? 11 : 4;

      const map = L.map(container, {
        center: [centerLat, centerLng],
        zoom: initZoom,
        zoomControl: false,
      });
      L.control.zoom({ position: 'bottomright' }).addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);

      map.on('click', (ev: L.LeafletMouseEvent) => {
        const target = pickingRef.current;
        if (!target) return;
        void triggerLightHaptic();
        const rawCoord =
          tileModeRef.current === 'autonavi'
            ? gcj02ToWgs84(ev.latlng.lat, ev.latlng.lng)
            : { lat: ev.latlng.lat, lng: ev.latlng.lng };
        void assignRef.current(target.id, {
          latitude: Number(rawCoord.lat.toFixed(6)),
          longitude: Number(rawCoord.lng.toFixed(6)),
        });
      });

      leafletMapRef.current = map;
    }

    const map = leafletMapRef.current;
    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }

    const tileUrl =
      tileMode === 'autonavi'
        ? 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}'
        : effectiveTheme === 'light'
          ? 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
          : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

    const subdomains = tileMode === 'autonavi' ? ['1', '2', '3', '4'] : ['a', 'b', 'c', 'd'];

    let consecutiveErrors = 0;
    const layer = L.tileLayer(tileUrl, {
      subdomains,
      maxZoom: 18,
      attribution: tileMode === 'autonavi' ? '© 高德地图' : '© OpenStreetMap · CARTO',
    });

    layer.on('tileload', () => {
      consecutiveErrors = 0;
    });
    layer.on('tileerror', () => {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 6) {
        setTileMode('offline');
      }
    });

    layer.addTo(map);
    tileLayerRef.current = layer;

    setTimeout(() => {
      map.invalidateSize();
    }, 60);
  }, [tileMode, effectiveTheme]);

  // Render Circular Photo-Thumbnail Cluster Pins on Leaflet
  useEffect(() => {
    const group = markersLayerRef.current;
    const map = leafletMapRef.current;
    if (!group || !map || tileMode === 'offline') return;

    group.clearLayers();
    for (const cluster of clusters) {
      const lead = cluster.photos[0];
      const avatar = thumbUrls[lead.id] || '';
      const wrapEl = document.createElement('div');
      wrapEl.className = 'lumina-pin-wrap';
      if (avatar) {
        const imgEl = document.createElement('img');
        imgEl.src = avatar;
        imgEl.alt = '';
        wrapEl.appendChild(imgEl);
      } else {
        const ph = document.createElement('div');
        ph.style.cssText = 'width:100%;height:100%;border-radius:50%;background:#1e293b;';
        wrapEl.appendChild(ph);
      }
      if (cluster.photos.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'lumina-pin-count';
        badge.textContent = String(cluster.photos.length);
        wrapEl.appendChild(badge);
      }

      const icon = L.divIcon({
        className: 'lumina-map-pin-icon',
        iconSize: [46, 46],
        iconAnchor: [23, 23],
        html: wrapEl,
      });

      const [dispLat, dispLng] = toDisplayLatLng(cluster.latitude, cluster.longitude, tileMode);
      const marker = L.marker([dispLat, dispLng], { icon });
      marker.on('click', () => {
        void triggerLightHaptic();
        setActiveClusterKey(cluster.key);
        map.flyTo([dispLat, dispLng], Math.max(map.getZoom(), 12), {
          duration: 0.45,
        });
      });
      marker.addTo(group);
    }
  }, [clusters, thumbUrls, tileMode]);

  // Fly to focused photo when entering from EXIF sheet
  useEffect(() => {
    if (!focusPhoto || !leafletMapRef.current || tileMode === 'offline') return;
    const coords = getEffectivePhotoCoordinates(focusPhoto);
    if (coords) {
      const [dispLat, dispLng] = toDisplayLatLng(coords.latitude, coords.longitude, tileMode);
      leafletMapRef.current.flyTo([dispLat, dispLng], 13, { duration: 0.5 });
    }
  }, [focusPhoto, tileMode]);

  useEffect(() => {
    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
    };
  }, []);

  // Offline Vector Equirectangular China/World Projection (lon: 70..140 for China focus or -180..180 world)
  const projectOfflinePoint = (lat: number, lng: number) => {
    // Focused East-Asia / China viewport (lng 72..138, lat 16..55) if within range, else world
    const x = ((lng - 70) / 70) * 360;
    const y = ((55 - lat) / 40) * 240;
    return {
      x: Math.max(16, Math.min(344, x)),
      y: Math.max(16, Math.min(224, y)),
    };
  };

  const handleOfflineSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pickingForPhoto) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : 360;
    const h = rect.height > 0 ? rect.height : 240;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / w));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / h));
    const lng = Number((70 + relX * 70).toFixed(5));
    const lat = Number((55 - relY * 40).toFixed(5));
    void triggerLightHaptic();
    void onAssignManualLocation(pickingForPhoto.id, { latitude: lat, longitude: lng });
  };

  return (
    <section className="footprint-shell anim-reveal">
      {/* Top Status & Map Layer Bar */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div className="row" style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
          <Compass size={15} color="var(--accent-gold)" />
          <span>
            <strong>{locatedCount} 幅已定位</strong> · {clusters.length} 处光影足迹
          </span>
          {unlocatedPhotos.length > 0 && (
            <button
              type="button"
              className="lg-pill"
              style={{ padding: '3px 9px', fontSize: '0.69rem' }}
              onClick={() => setShowUnlocatedDrawer((v) => !v)}
            >
              <PlusCircle size={11} /> 补标无 GPS 作品 ({unlocatedPhotos.length})
            </button>
          )}
        </div>

        <div className="row" style={{ gap: 4 }}>
          {(
            [
              ['autonavi', '街道地图'],
              ['carto', '极简底图'],
              ['offline', '离线底图'],
            ] as Array<[TileSourceMode, string]>
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={`lg-pill ${tileMode === m ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: '0.69rem' }}
              onClick={() => setTileMode(m)}
            >
              {m === 'offline' ? <WifiOff size={11} /> : <Globe size={11} />}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Active Manual Coordinate Picking Banner */}
      {pickingForPhoto && (
        <div
          className="lg-surface"
          style={{
            padding: '9px 12px',
            borderRadius: 16,
            border: '1px solid rgba(251, 191, 36, 0.55)',
          }}
        >
          <div className="row-between">
            <span style={{ fontSize: '0.76rem', color: 'var(--accent-gold)', fontWeight: 600 }}>
              正在为 {pickingForPhoto.collectionNumber} 标注拍摄足迹：请直接在地图点击位置或选常用城市
            </span>
            <button
              type="button"
              className="lg-pill"
              style={{ padding: '3px 8px', fontSize: '0.68rem' }}
              onClick={onCancelPicking}
            >
              <X size={11} /> 取消
            </button>
          </div>
          <div className="chip-row hide-scrollbar" style={{ marginTop: 6 }}>
            {QUICK_CITIES.map((c) => (
              <button
                key={c.name}
                type="button"
                className="lg-pill"
                style={{ padding: '3px 9px', fontSize: '0.69rem' }}
                onClick={() =>
                  void onAssignManualLocation(pickingForPhoto.id, {
                    latitude: c.lat,
                    longitude: c.lng,
                    label: c.name,
                  })
                }
              >
                <MapPin size={10} /> {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Unlocated Photos Quick Picker Strip */}
      {showUnlocatedDrawer && unlocatedPhotos.length > 0 && !pickingForPhoto && (
        <div className="lg-surface" style={{ padding: '9px 11px', borderRadius: 16 }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: 6 }}>
            点选一幅未带 GPS 的相机作品（如富士 X-T30 II），即可在地图上补标拍摄足迹：
          </div>
          <div className="chip-row hide-scrollbar">
            {unlocatedPhotos.map((p) => (
              <button
                key={p.id}
                type="button"
                className="lg-pill"
                style={{ padding: '4px 9px', fontSize: '0.71rem' }}
                onClick={() => {
                  setShowUnlocatedDrawer(false);
                  onStartPickingForPhoto?.(p);
                }}
              >
                {thumbUrls[p.id] && (
                  <img
                    src={thumbUrls[p.id]}
                    alt=""
                    style={{ width: 18, height: 18, borderRadius: 4, objectFit: 'cover' }}
                  />
                )}
                <span>{sanitizeImportedTitle(p.backNote.title) || p.collectionNumber}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Map Stage: Online Street Tiles OR Offline Vector China/World Canvas */}
      <div
        className={`footprint-map-frame ${
          tileMode === 'autonavi' && effectiveTheme === 'dark' ? 'is-dark-autonavi' : ''
        }`}
      >
        {tileMode !== 'offline' ? (
          <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
        ) : (
          <svg
            data-testid="offline-footprint-svg"
            viewBox="0 0 360 240"
            onClick={handleOfflineSvgClick}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              cursor: pickingForPhoto ? 'crosshair' : 'default',
              background:
                effectiveTheme === 'light'
                  ? 'radial-gradient(circle at 50% 45%, #f8fafc 0%, #dbeafe 100%)'
                  : 'radial-gradient(circle at 50% 45%, #131c2e 0%, #070a12 100%)',
            }}
          >
            {/* Graticule Lat/Lng Grid */}
            {[40, 80, 120, 160, 200].map((y) => (
              <line
                key={`lat-${y}`}
                x1={0}
                y1={y}
                x2={360}
                y2={y}
                stroke={effectiveTheme === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.12)'}
                strokeDasharray="3 3"
              />
            ))}
            {[60, 120, 180, 240, 300].map((x) => (
              <line
                key={`lng-${x}`}
                x1={x}
                y1={0}
                x2={x}
                y2={240}
                stroke={effectiveTheme === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.12)'}
                strokeDasharray="3 3"
              />
            ))}

            {/* Stylized China & East Asia Vector Outline */}
            <path
              d="M42,88 L76,62 L125,58 L168,72 L212,48 L266,32 L298,52 L286,88 L268,108 L274,136 L256,168 L224,188 L188,186 L158,176 L128,162 L88,144 L52,118 Z"
              fill={effectiveTheme === 'light' ? 'rgba(59,130,246,0.1)' : 'rgba(56,189,248,0.08)'}
              stroke={effectiveTheme === 'light' ? 'rgba(30,64,175,0.35)' : 'rgba(125,211,252,0.35)'}
              strokeWidth={1.2}
            />

            {/* Reference Major City Dots */}
            {QUICK_CITIES.map((city) => {
              const pt = projectOfflinePoint(city.lat, city.lng);
              return (
                <g key={city.name} opacity={0.55}>
                  <circle cx={pt.x} cy={pt.y} r={1.8} fill="currentColor" />
                  <text
                    x={pt.x + 4}
                    y={pt.y + 3}
                    fontSize={7}
                    fill={effectiveTheme === 'light' ? '#334155' : '#94a3b8'}
                  >
                    {city.name}
                  </text>
                </g>
              );
            })}

            {/* Photo Footprint Cluster Pins */}
            {clusters.map((cluster) => {
              const pt = projectOfflinePoint(cluster.latitude, cluster.longitude);
              return (
                <g
                  key={cluster.key}
                  style={{ cursor: 'pointer' }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void triggerLightHaptic();
                    setActiveClusterKey(cluster.key);
                  }}
                >
                  <circle cx={pt.x} cy={pt.y} r={13} fill="rgba(245, 158, 11, 0.24)" />
                  <circle cx={pt.x} cy={pt.y} r={7.5} fill="#f59e0b" stroke="#fef3c7" strokeWidth={1.4} />
                  <text
                    x={pt.x}
                    y={pt.y + 2.8}
                    textAnchor="middle"
                    fontSize={7.5}
                    fontWeight="bold"
                    fill="#111827"
                  >
                    {cluster.photos.length}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Selected Footprint Cluster Photo Strip */}
      {activeCluster && (
        <div className="lg-surface anim-reveal" style={{ padding: '10px 12px', borderRadius: 18 }}>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <span style={{ fontSize: '0.77rem', fontWeight: 600 }}>
              该足迹点共 {activeCluster.photos.length} 幅作品 ({activeCluster.latitude.toFixed(3)}°,{' '}
              {activeCluster.longitude.toFixed(3)}°)
            </span>
            <button
              type="button"
              className="lg-pill"
              style={{ padding: '2px 8px', fontSize: '0.68rem' }}
              onClick={() => setActiveClusterKey(null)}
            >
              收起
            </button>
          </div>
          <div className="chip-row hide-scrollbar">
            {activeCluster.photos.map((p) => (
              <div
                key={p.id}
                onClick={() => onSelectPhoto(p)}
                style={{
                  width: 76,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div
                  style={{
                    width: 76,
                    height: 76,
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: '1px solid rgba(253, 230, 138, 0.45)',
                    background: '#111',
                  }}
                >
                  {thumbUrls[p.id] && (
                    <img
                      src={thumbUrls[p.id]}
                      alt=""
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  )}
                </div>
                <span
                  style={{
                    fontSize: '0.64rem',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {sanitizeImportedTitle(p.backNote.title) || p.collectionNumber}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
