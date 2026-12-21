import { Dices, Images, Plus, Settings, Stamp } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';

interface FloatingDockProps {
  activeSection: 'gallery' | 'blindbox' | 'watermark' | 'settings';
  hasPhotos: boolean;
  onGoGallery: () => void;
  onOpenBlindBox: () => void;
  onTriggerImport: () => void;
  onOpenWatermarkStudio: () => void;
  onOpenSettings: () => void;
}

export function FloatingDock({
  activeSection,
  hasPhotos,
  onGoGallery,
  onOpenBlindBox,
  onTriggerImport,
  onOpenWatermarkStudio,
  onOpenSettings,
}: FloatingDockProps) {
  return (
    <nav className="dock lg-surface" aria-label="底部主导航">
      <button
        type="button"
        className={`dock-btn ${activeSection === 'gallery' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onGoGallery();
        }}
      >
        <Images size={20} />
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
        <Dices size={20} />
        <span>拾光抽卡</span>
      </button>

      <div className="dock-orb-wrap">
        <button
          type="button"
          className="dock-orb"
          aria-label="导入无损原图"
          onClick={() => {
            void triggerLightHaptic();
            onTriggerImport();
          }}
        >
          <Plus size={26} strokeWidth={2.4} />
        </button>
        <span>入馆原图</span>
      </div>

      <button
        type="button"
        className={`dock-btn ${activeSection === 'watermark' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onOpenWatermarkStudio();
        }}
      >
        <Stamp size={20} />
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
        <Settings size={20} />
        <span>设置备份</span>
      </button>
    </nav>
  );
}
