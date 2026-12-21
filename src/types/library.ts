export type FramingMode = 'borderless' | 'crystal' | 'museum' | 'polaroid';

export type GalleryViewMode = 'masonry' | 'deck3d' | 'contactSheet';

export type BackFontFamily = 'serif-cn' | 'handwriting' | 'sans-modern' | 'mono-typewriter';

export type BackInkColor = '#FDE68A' | '#F8FAFC' | '#FDBA74' | '#BAE6FD' | 'ambient';

export type WatermarkTemplateId = 'master-bar' | 'liquid-badge' | 'corner-sign' | 'film-timestamp';

export type ViewerMode = 'Browse1X' | 'Flip3D' | 'ZoomRaw';

export interface ExifMeta {
  make?: string;
  model?: string;
  lensModel?: string;
  focalLength?: number;
  focalLengthEquivalent?: number;
  fNumber?: number;
  exposureTime?: string;
  iso?: number;
  capturedAt?: number;
  latitude?: number;
  longitude?: number;
  orientation?: number;
}

export interface BackSideNote {
  title: string;
  content: string;
  locationText: string;
  fontFamily: BackFontFamily;
  fontSize: 'sm' | 'md' | 'lg';
  textAlign: 'left' | 'center' | 'right';
  bold: boolean;
  italic: boolean;
  inkColor: BackInkColor;
  showPostmark: boolean;
}

export interface PhotoItem {
  id: string;
  collectionNumber: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  originalPath: string;
  thumbPath: string;
  importedAt: number;
  capturedAt?: number;
  exif: ExifMeta;
  palette: [string, string, string];
  albumIds: string[];
  rating: number;
  isMasterpiece: boolean;
  framingMode: FramingMode;
  backNote: BackSideNote;
  isSample?: boolean;
}

export interface Album {
  id: string;
  name: string;
  description: string;
  coverPhotoId?: string;
  createdAt: number;
  order: number;
}

export interface WatermarkPreset {
  id: string;
  name: string;
  templateId: WatermarkTemplateId;
  customSignature: string;
  showCameraModel: boolean;
  showExifParams: boolean;
  showDate: boolean;
  barTheme: 'light' | 'dark' | 'glass';
  position: 'bottom-right' | 'bottom-left' | 'bottom-center';
  opacity: number;
  fontScale: number;
  enabledInViewer: boolean;
}

export interface AppSettings {
  galleryTitle: string;
  gallerySubtitle: string;
  photographerName: string;
  autoPopupFeelingOnImport: boolean;
  defaultViewMode: GalleryViewMode;
  defaultFramingMode: FramingMode;
  slideshowIntervalSec: 3 | 5 | 8;
  activeWatermarkPresetId: string;
}

export interface LibrarySnapshot {
  version: number;
  nextCollectionSeq: number;
  photos: PhotoItem[];
  albums: Album[];
  watermarkPresets: WatermarkPreset[];
  settings: AppSettings;
}

export interface GalleryFilter {
  albumId?: string;
  focalLength?: string;
  cameraModel?: string;
  onlyMasterpiece?: boolean;
  minRating?: number;
  searchQuery?: string;
}

export interface RawPhotoInput {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  albumIds?: string[];
  initialNote?: Partial<BackSideNote>;
  exifOverride?: ExifMeta;
  isSample?: boolean;
}

export const DEFAULT_BACK_SIDE_NOTE: BackSideNote = {
  title: '',
  content: '',
  locationText: '',
  fontFamily: 'serif-cn',
  fontSize: 'md',
  textAlign: 'left',
  bold: false,
  italic: false,
  inkColor: '#FDE68A',
  showPostmark: true,
};

export const DEFAULT_WATERMARK_PRESETS: WatermarkPreset[] = [
  {
    id: 'wm-master-light',
    name: '大师白边参数底栏',
    templateId: 'master-bar',
    customSignature: 'LUMINA FOLIO · ARCHIVE',
    showCameraModel: true,
    showExifParams: true,
    showDate: true,
    barTheme: 'light',
    position: 'bottom-center',
    opacity: 1,
    fontScale: 1,
    enabledInViewer: false,
  },
  {
    id: 'wm-master-dark',
    name: '暗房黑曜参数底栏',
    templateId: 'master-bar',
    customSignature: 'LUMINA FOLIO · DARKROOM',
    showCameraModel: true,
    showExifParams: true,
    showDate: true,
    barTheme: 'dark',
    position: 'bottom-center',
    opacity: 1,
    fontScale: 1,
    enabledInViewer: false,
  },
  {
    id: 'wm-liquid-badge',
    name: '液态玻璃悬浮铭牌',
    templateId: 'liquid-badge',
    customSignature: '© 私人摄影馆藏',
    showCameraModel: true,
    showExifParams: true,
    showDate: false,
    barTheme: 'glass',
    position: 'bottom-right',
    opacity: 0.92,
    fontScale: 1,
    enabledInViewer: false,
  },
  {
    id: 'wm-corner-sign',
    name: '角落极简签名',
    templateId: 'corner-sign',
    customSignature: '© LUMINA ARCHIVE',
    showCameraModel: true,
    showExifParams: true,
    showDate: false,
    barTheme: 'dark',
    position: 'bottom-right',
    opacity: 0.88,
    fontScale: 1,
    enabledInViewer: false,
  },
  {
    id: 'wm-film-stamp',
    name: '复古胶片日期烙印',
    templateId: 'film-timestamp',
    customSignature: 'ORIGINAL RAW',
    showCameraModel: false,
    showExifParams: true,
    showDate: true,
    barTheme: 'dark',
    position: 'bottom-right',
    opacity: 0.9,
    fontScale: 1,
    enabledInViewer: false,
  },
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  galleryTitle: '流光影集',
  gallerySubtitle: 'PRIVATE DARKROOM & 3D ARCHIVE',
  photographerName: '私人摄影馆藏',
  autoPopupFeelingOnImport: true,
  defaultViewMode: 'masonry',
  defaultFramingMode: 'borderless',
  slideshowIntervalSec: 5,
  activeWatermarkPresetId: 'wm-master-light',
};
