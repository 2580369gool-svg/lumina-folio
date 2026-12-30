import { Camera, Images, Palette, Plus, Settings } from 'lucide-react';
import { m } from 'motion/react';
import { memo } from 'react';
import { triggerLightHaptic } from '../media/haptics';
import { SPRING_CAPSULE } from '../motion/spring';

interface FloatingDockProps {
  activeSection: 'gallery' | 'viewfinder' | 'spectrum' | 'settings';
  chromeHidden?: boolean;
  hasPhotos: boolean;
  onGoGallery: () => void;
  onOpenViewfinder: () => void;
  onOpenImportMenu: () => void;
  onOpenSpectrum: () => void;
  onOpenSettings: () => void;
}

export const FloatingDock = memo(function FloatingDock({
  activeSection,
  chromeHidden = false,
  hasPhotos,
  onGoGallery,
  onOpenViewfinder,
  onOpenImportMenu,
  onOpenSpectrum,
  onOpenSettings,
}: FloatingDockProps) {
  const renderTab = (
    id: 'gallery' | 'viewfinder' | 'spectrum' | 'settings',
    label: string,
    icon: React.ReactNode,
    onClick: () => void
  ) => {
    const isActive = activeSection === id;
    return (
      <button
        type="button"
        className={`dock-btn ${isActive ? 'active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
        onClick={onClick}
      >
        {isActive && (
          <m.span
            layoutId="dock-active-pill"
            className="dock-active-pill"
            aria-hidden="true"
            transition={SPRING_CAPSULE}
          />
        )}
        <m.span
          className="dock-btn-icon"
          animate={{ scale: isActive ? 1.07 : 1, y: isActive ? -0.5 : 0 }}
          transition={SPRING_CAPSULE}
        >
          {icon}
        </m.span>
        <span className="dock-btn-label">{label}</span>
      </button>
    );
  };

  return (
    <nav className={`dock ${chromeHidden ? 'is-chrome-hidden' : ''}`} aria-label="底部主导航">
      {renderTab('gallery', '展厅', <Images size={18} />, () => {
        void triggerLightHaptic();
        onGoGallery();
      })}

      {renderTab('viewfinder', '取景印相', <Camera size={18} />, () => {
        void triggerLightHaptic();
        if (hasPhotos) onOpenViewfinder();
        else onOpenImportMenu();
      })}

      <m.button
        type="button"
        className="dock-add-pill"
        aria-label="入馆菜单"
        whileTap={{ scale: 0.94 }}
        transition={SPRING_CAPSULE}
        onClick={() => {
          void triggerLightHaptic();
          onOpenImportMenu();
        }}
      >
        <Plus size={15} strokeWidth={2.5} />
        <span>入馆</span>
      </m.button>

      {renderTab('spectrum', '光影色谱', <Palette size={18} />, () => {
        void triggerLightHaptic();
        onOpenSpectrum();
      })}

      {renderTab('settings', '设置', <Settings size={18} />, () => {
        void triggerLightHaptic();
        onOpenSettings();
      })}
    </nav>
  );
});
