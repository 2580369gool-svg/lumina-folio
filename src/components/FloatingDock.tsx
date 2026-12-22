import { Camera, Dices, Images, Plus, Settings, Stamp } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';

interface FloatingDockProps {
  activeSection: 'gallery' | 'blindbox' | 'watermark' | 'settings';
  chromeHidden?: boolean;
  hasPhotos: boolean;
  onGoGallery: () => void;
  onOpenBlindBox: () => void;
  onTriggerImport: () => void;
  onTriggerCamera?: () => void;
  onOpenWatermarkStudio: () => void;
  onOpenSettings: () => void;
}

export function FloatingDock({
  activeSection,
  chromeHidden = false,
  hasPhotos,
  onGoGallery,
  onOpenBlindBox,
  onTriggerImport,
  onTriggerCamera,
  onOpenWatermarkStudio,
  onOpenSettings,
}: FloatingDockProps) {
  return (
    <nav className={`dock ${chromeHidden ? 'is-chrome-hidden' : ''}`} aria-label="底部主导航">
      <button
        type="button"
        className={`dock-btn ${activeSection === 'gallery' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onGoGallery();
        }}
      >
        <Images size={18} />
        <span>展厅</span>
      </button>

      <button
        type="button"
        className={`dock-btn ${activeSection === 'blindbox' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          if (hasPhotos) onOpenBlindBox();
          else onTriggerImport();
        }}
      >
        <Dices size={18} />
        <span>拾光抽卡</span>
      </button>

      <div className="dock-center-group">
        <button
          type="button"
          className="dock-add-pill"
          aria-label="导入无损原图"
          onClick={() => {
            void triggerLightHaptic();
            onTriggerImport();
          }}
        >
          <Plus size={15} strokeWidth={2.5} />
          <span>入馆</span>
        </button>

        {onTriggerCamera && (
          <button
            type="button"
            className="dock-cam-btn"
            aria-label="调用相机拍摄"
            title="调用系统相机直拍原图入馆"
            onClick={() => {
              void triggerLightHaptic();
              onTriggerCamera();
            }}
          >
            <Camera size={15} />
          </button>
        )}
      </div>

      <button
        type="button"
        className={`dock-btn ${activeSection === 'watermark' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onOpenWatermarkStudio();
        }}
      >
        <Stamp size={18} />
        <span>水印工坊</span>
      </button>

      <button
        type="button"
        className={`dock-btn ${activeSection === 'settings' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onOpenSettings();
        }}
      >
        <Settings size={18} />
        <span>设置备份</span>
      </button>
    </nav>
  );
}
