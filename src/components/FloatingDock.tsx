import { Dices, Images, Palette, Plus, Settings } from 'lucide-react';
import { triggerLightHaptic } from '../media/haptics';

interface FloatingDockProps {
  activeSection: 'gallery' | 'blindbox' | 'spectrum' | 'settings';
  chromeHidden?: boolean;
  hasPhotos: boolean;
  onGoGallery: () => void;
  onOpenBlindBox: () => void;
  onOpenImportMenu: () => void;
  onOpenSpectrum: () => void;
  onOpenSettings: () => void;
}

export function FloatingDock({
  activeSection,
  chromeHidden = false,
  hasPhotos,
  onGoGallery,
  onOpenBlindBox,
  onOpenImportMenu,
  onOpenSpectrum,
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
          else onOpenImportMenu();
        }}
      >
        <Dices size={18} />
        <span>拾光抽卡</span>
      </button>

      <button
        type="button"
        className="dock-add-pill"
        aria-label="入馆菜单"
        onClick={() => {
          void triggerLightHaptic();
          onOpenImportMenu();
        }}
      >
        <Plus size={15} strokeWidth={2.5} />
        <span>入馆</span>
      </button>

      <button
        type="button"
        className={`dock-btn ${activeSection === 'spectrum' ? 'active' : ''}`}
        onClick={() => {
          void triggerLightHaptic();
          onOpenSpectrum();
        }}
      >
        <Palette size={18} />
        <span>光影色谱</span>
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
        <span>设置</span>
      </button>
    </nav>
  );
}
